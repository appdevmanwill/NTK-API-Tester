package com.ntk.apitester

import org.json.JSONObject
import java.net.Proxy
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** Only the vendor-documented free get_balance tool, on a fixed same-origin URL. */
internal object BalanceRead {
    private const val VERSION="2025-06-18"
    private const val MAX_BODY=262144
    private val init="""{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"NTK API Tester","version":"0.3.0"}}}"""
    private val ready="""{"jsonrpc":"2.0","method":"notifications/initialized"}"""
    private val balance="""{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_balance","arguments":{}}}"""
    private data class Reply(val code:Int,val data:JSONObject?,val session:String?)
    private fun request(endpoint:String,key:String,body:String,id:Int?,session:String?):Reply {
        val c=URL(endpoint).openConnection(Proxy.NO_PROXY) as HttpsURLConnection
        try {
            c.requestMethod="POST";c.instanceFollowRedirects=false;c.useCaches=false
            c.connectTimeout=6000;c.readTimeout=6000;c.doOutput=true
            c.setRequestProperty("Authorization","Bearer $key")
            c.setRequestProperty("Content-Type","application/json")
            c.setRequestProperty("Accept","application/json, text/event-stream")
            c.setRequestProperty("MCP-Protocol-Version",VERSION)
            session?.let { c.setRequestProperty("Mcp-Session-Id",it) }
            val bytes=body.encodeToByteArray(); c.setFixedLengthStreamingMode(bytes.size)
            c.outputStream.use { it.write(bytes) }
            val status=c.responseCode
            val next=c.getHeaderField("Mcp-Session-Id")?.takeIf { it.length in 1..256 && it.all { ch->ch.code in 33..126 } }
            if(status !in 200..299||id==null||status==202||status==204) return Reply(status,null,next)
            val data=c.inputStream.use { input ->
                if(c.contentType?.startsWith("text/event-stream")==true) {
                    // Stop as soon as matching reply arrives, never keep a live stream.
                    val line=java.io.ByteArrayOutputStream(); var count=0
                    var answer:JSONObject?=null
                    while(count<MAX_BODY) {
                        val b=input.read(); if(b<0)break;count++
                        if(b==10){
                            val text=line.toString("UTF-8").trimEnd('\r')
                            if(text.startsWith("data:")){
                                val obj=runCatching{JSONObject(text.substringAfter(':').trim())}.getOrNull()
                                if(obj?.opt("id")==id){answer=obj;break}
                            }
                            line.reset()
                        }else line.write(b)
                    }
                    answer
                }else{
                    val out=java.io.ByteArrayOutputStream();val block=ByteArray(4096)
                    while(true){val n=input.read(block);if(n<0)break;if(out.size()+n>MAX_BODY)return Reply(status,null,next);out.write(block,0,n)}
                    JSONObject(out.toString("UTF-8")).takeIf{it.opt("id")==id}
                }
            }
            return Reply(status,data,next)
        }finally{c.disconnect()}
    }
    fun parse(provider:Provider,data:JSONObject,now:Long): List<QuotaMetric> {
        // Structured JSON only. Explicit field names or documented balance object;
        // unknown shapes remain unavailable rather than trying to extract numbers
        // from provider free text or treating balance as model token allowance.
        val fields=data.optJSONObject("balance")?:data
        fun v(name:String)=Quota.number(fields.opt(name))
        return when(provider){
            Provider.AIRFORCE-> listOfNotNull((v("balance_cents")?:v("balanceCents"))?.let{QuotaMetric("Pay-as-you-go balance","Account","US cents",remaining=it)})
            Provider.NARAROUTER->buildList {
                v("total")?.let{add(QuotaMetric("Credit total","Account","IDR",remaining=it))}
                v("held")?.let{add(QuotaMetric("Credit held","Account","IDR",used=it))}
                v("available")?.let{add(QuotaMetric("Credit available","Account","IDR",remaining=it))}
                val web=data.optJSONObject("web")?:data.optJSONObject("daily_web_allowance")
                val remaining=Quota.number(web?.opt("remaining"))?:Quota.number(data.opt("daily_web_remaining"))?:Quota.number(data.opt("web_remaining"))
                remaining?.let { add(QuotaMetric("Free daily web allowance","Account; web reads/searches only","requests",
                    used=Quota.number(web?.opt("used")),limit=Quota.number(web?.opt("limit")),remaining=it,resetUnixMs=Quota.resetAt("daily",now))) }
            }
            else-> emptyList()
        }
    }
    fun read(provider:Provider,key:String,base:Check):Check {
        val endpoint=when(provider){
            Provider.AIRFORCE->"https://api.airforce/mcp"
            Provider.NARAROUTER->"https://router.bynara.id/mcp"
            else->return base
        }
        fun unavailable(reason:String)=base.copy(note=provider.availability()+" Balance check unavailable: "+reason)
        return try{
            val i=request(endpoint,key,init,1,null)
            val result=i.data?.optJSONObject("result")
            if(i.code !in 200..299 || result==null) return unavailable("initialization not accepted (HTTP "+i.code+").")
            if(result.opt("protocolVersion")!=VERSION) return unavailable("unsupported MCP protocol version.")
            val notification=request(endpoint,key,ready,null,i.session)
            if(notification.code !in 200..299) return unavailable("session not accepted.")
            val b=request(endpoint,key,balance,2,i.session)
            val tool=b.data?.optJSONObject("result")
            if(b.code !in 200..299||tool==null||tool.optBoolean("isError",false)) return unavailable("provider did not return balance metadata.")
            val explicit=tool.optJSONObject("structuredContent")
                ?:tool.optJSONArray("content")?.optJSONObject(0)?.takeIf{it.opt("type")=="text"}?.optString("text")?.let { runCatching{JSONObject(it)}.getOrNull() }
            val values=explicit?.let { parse(provider,it,System.currentTimeMillis()) } ?: emptyList()
            base.copy(status="Authenticated balance endpoint. No generation tested.",health="Authenticated",metrics=base.metrics+values,
                source=base.source+" + "+endpoint,note=provider.availability()+if(values.isEmpty())" No recognized balance fields returned." else " Balance is not model-token quota.")
        }catch(_:Exception){unavailable("network or protocol error.")}
    }
}
