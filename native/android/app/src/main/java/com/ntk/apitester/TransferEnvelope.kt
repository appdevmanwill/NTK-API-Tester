package com.ntk.apitester

import java.io.InputStream
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

object TransferEnvelope {
    const val MAX = 8*1024*1024
    private val encrypted="NTKAPIB1".encodeToByteArray()
    private val plain="NTKAPIP1".encodeToByteArray()
    private val random=SecureRandom()
    private const val HEADER=36
    private const val TAG=16
    enum class Kind { ENCRYPTED, PLAIN }
    fun kind(data:ByteArray):Kind {
        require(data.size in 9..MAX)
        val prefix=data.copyOfRange(0,8)
        return when {
            prefix.contentEquals(encrypted) && data.size>HEADER+TAG -> Kind.ENCRYPTED
            prefix.contentEquals(plain) -> Kind.PLAIN
            else -> throw IllegalArgumentException("Invalid or unsupported backup.")
        }
    }
    fun validatePassphrase(value:String) {
        require(value.encodeToByteArray().size<=256)
        var i=0;var count=0
        while(i<value.length){
            val c=value[i]
            val cp=if(Character.isHighSurrogate(c)){
                require(i+1<value.length&&Character.isLowSurrogate(value[i+1]))
                Character.toCodePoint(c,value[++i])
            }else{
                require(!Character.isLowSurrogate(c))
                c.code
            }
            require(!Character.isISOControl(cp));++count;++i
        }
        require(count>=12)
    }
    private fun secure(data:ByteArray,offset:Int,len:Int,header:ByteArray,pass:String,mode:Int):ByteArray {
        validatePassphrase(pass)
        val chars=pass.toCharArray()
        val spec=PBEKeySpec(chars,header.copyOfRange(8,24),600000,256)
        chars.fill('\u0000')
        val key=try{SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded}finally{spec.clearPassword()}
        try{
            return Cipher.getInstance("AES/GCM/NoPadding").apply {
                init(mode,SecretKeySpec(key,"AES"),GCMParameterSpec(128,header.copyOfRange(24,36)))
                updateAAD(header)
            }.doFinal(data,offset,len)
        }finally{key.fill(0)}
    }
    fun encode(json:ByteArray,kind:Kind,pass:String):ByteArray {
        require(json.isNotEmpty()&&json.size<=MAX-(if(kind==Kind.PLAIN)8 else HEADER+TAG))
        if(kind==Kind.PLAIN)return plain+json
        val header=ByteArray(HEADER);random.nextBytes(header);encrypted.copyInto(header)
        return header+secure(json,0,json.size,header,pass,Cipher.ENCRYPT_MODE)
    }
    fun decode(data:ByteArray,kind:Kind,pass:String):ByteArray {
        require(kind(data)==kind)
        if(kind==Kind.PLAIN)return data.copyOfRange(8,data.size)
        val header=data.copyOfRange(0,HEADER)
        return secure(data,HEADER,data.size-HEADER,header,pass,Cipher.DECRYPT_MODE)
    }
    fun read(input:InputStream):ByteArray {
        val out=java.io.ByteArrayOutputStream();val buf=ByteArray(8192)
        try{
            while(true){val len=input.read(buf);if(len<0)break;require(out.size()+len<=MAX);out.write(buf,0,len)}
            return out.toByteArray()
        }finally{buf.fill(0)}
    }
}
