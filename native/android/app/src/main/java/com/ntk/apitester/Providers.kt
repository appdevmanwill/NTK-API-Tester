package com.ntk.apitester

import org.json.JSONObject
import java.net.Proxy
import java.net.URL
import javax.net.ssl.HttpsURLConnection

data class Check(val status:String,val models:List<String>?=null)
enum class Provider(val title:String, private val endpoint:String) {
    GROQ("Groq", "https://api.groq.com/openai/v1/models"),
    GEMINI("Google Gemini","https://generativelanguage.googleapis.com/v1beta/models?pageSize=100"),
    OPENROUTER("OpenRouter","https://openrouter.ai/api/v1/key");
    fun check(raw: ByteArray): Check {
        if (raw.size !in 12..500 || raw.any { it.toInt() !in 33..126 }) return Check("Enter a complete key without spaces.")
        var connection: HttpsURLConnection? = null
        return try {
            val c = (URL(endpoint).openConnection(Proxy.NO_PROXY) as HttpsURLConnection).also { connection=it }
            c.instanceFollowRedirects=false
            c.useCaches=false
            c.connectTimeout=6000
            c.readTimeout=6000
            c.setRequestProperty("Accept","application/json")
            val key=raw.decodeToString()
            if (this == GEMINI) c.setRequestProperty("x-goog-api-key",key)
            else c.setRequestProperty("Authorization","Bearer $key")
            when(c.responseCode) {
                401 -> Check("Key rejected.")
                403 -> Check("Access denied. Check key permissions.")
                429 -> Check("Rate limited. Try again later.")
                in 200..299 -> c.inputStream.use { stream ->
                    val chunks = java.io.ByteArrayOutputStream()
                    val block=ByteArray(8192)
                    while(true) {
                        val n=stream.read(block)
                        if(n<0) break
                        if(chunks.size()+n>1_048_576) return Check("Provider response is too large.")
                        chunks.write(block,0,n)
                    }
                    val obj=JSONObject(chunks.toString("UTF-8"))
                    if (this == OPENROUTER) {
                        if (obj.optJSONObject("data") != null) Check("Key authenticated. Model access not checked.")
                        else Check("Provider did not confirm key access.")
                    } else {
                        val rows=obj.optJSONArray(if(this==GEMINI) "models" else "data")
                            ?: return Check("Provider did not return a model list.")
                        val names=buildList {
                            for(i in 0 until minOf(rows.length(),100)) {
                                val name=rows.optJSONObject(i)?.optString(if(this@Provider==GEMINI)"name" else "id") ?: continue
                                if(name.length in 1..160 && name.all { it.code in 33..126 } && !name.contains(key)) add(name)
                            }
                        }
                        Check("Connection works. No generation tested.",names)
                    }
                }
                else -> Check("Unexpected provider response.")
            }
        } catch(_:java.net.SocketTimeoutException) { Check("Provider connection timed out.") }
          catch(_:Exception) { Check("Could not complete a secure provider check.") }
          finally { connection?.disconnect() }
    }
}
