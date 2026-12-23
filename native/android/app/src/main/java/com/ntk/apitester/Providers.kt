package com.ntk.apitester

import org.json.JSONObject
import java.net.Proxy
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import java.util.Locale

data class Check(
    val status:String,val models:List<String>?=null,val health:String="Unavailable",
    val metrics:List<QuotaMetric> = emptyList(),val source:String="Local check",val note:String="No provider usage metrics reported."
)
enum class Provider(
    val title:String,
    internal val endpoint:String,
    internal val header:String="Authorization",
    private val rowsField:String="data",
    private val idField:String="id"
) {
    GROQ("Groq", "https://api.groq.com/openai/v1/models"),
    GEMINI("Google Gemini","https://generativelanguage.googleapis.com/v1beta/models?pageSize=100","x-goog-api-key","models","name"),
    OPENROUTER("OpenRouter","https://openrouter.ai/api/v1/key"),
    AIRFORCE("Airforce","https://api.airforce/v1/models"),
    COHERE("Cohere","https://api.cohere.com/v1/models",rowsField="models",idField="name"),
    NARAROUTER("NaraRouter","https://router.bynara.id/v1/models"),
    SAMBANOVA("SambaNova","https://api.sambanova.ai/v1/models");

    internal fun headerValue(key:String)=if(header=="Authorization") "Bearer $key" else key
    fun availability():String=when(this) {
        OPENROUTER->"Key spend, caps, effective budget and reported free-model allowance. Not account credit balance."
        GROQ->"Rate-limit headers when present: requests/day, tokens/minute. Organization/project limits can be shared."
        SAMBANOVA->"Requests/minute and day only if documented rate-limit headers are present; model/account limits may be shared."
        GEMINI->"Project/model quota and usage are in Google AI Studio. Standard API key metadata does not expose live usage."
        COHERE->"Trial/production usage is managed in the provider dashboard; model listing does not return remaining allowance."
        AIRFORCE->"Free balance metadata read; pay-as-you-go US cents when provider returns recognized fields. Public model catalog alone does not confirm key."
        NARAROUTER->"Free balance metadata read; IDR credits and daily web allowance are not model-token quota."
    }
    private fun rates(headers:Map<String,String>,now:Long)=when(this) {
        GROQ->listOfNotNull(Quota.rateMetric("Requests per day","Organization/project; shared quota","requests","requests",headers,now),
            Quota.rateMetric("Tokens per minute","Organization/project; shared quota","tokens","tokens",headers,now))
        SAMBANOVA->listOfNotNull(Quota.rateMetric("Requests per minute","Provider model/account; may be shared","requests","requests",headers,now),
            Quota.rateMetric("Requests per day","Provider model/account; may be shared","requests","requests-day",headers,now))
        else-> emptyList()
    }
    // Parse only documented, bounded metadata; never store arbitrary bodies, key values,
    // provider-returned account identifiers or free text.
    internal fun parseResponse(body:String,key:String,headers:Map<String,String> = emptyMap(),now:Long=System.currentTimeMillis()):Check {
        val obj=JSONObject(body)
        if(this==OPENROUTER) {
            val data=obj.optJSONObject("data") ?: return Check("Provider did not confirm key access.",source=endpoint,note=availability())
            val (metrics,note)=Quota.router(data,now)
            return Check("Key authenticated. Model access not checked.",health="Authenticated",metrics=metrics,source=endpoint,note=note)
        }
        val rows=obj.optJSONArray(rowsField) ?: return Check("Provider did not return a model list.",source=endpoint,note=availability())
        val names=buildList {
            for(i in 0 until minOf(rows.length(),1000)) {
                val name=rows.optJSONObject(i)?.optString(idField) ?: continue
                if(name.length in 1..160 && name.all { it.code in 33..126 } && !name.contains(key)) add(name)
            }
        }.distinct()
        val metrics=rates(headers,now)
        val note=availability() + if(metrics.isEmpty()) " No live usage or allowance was returned by this check." else " Used is calculated only from a returned limit and remaining amount in the same window."
        return if(this==AIRFORCE) Check("Catalog reachable. Key validity not independently verified.",names,"Catalog only",metrics,endpoint,note)
        else Check("Connection works. No generation tested.",names,"Metadata accessible",metrics,endpoint,note)
    }
    private fun failure(status:Int,headers:Map<String,String>,now:Long):Check {
        val metrics=if(status==429)rates(headers,now) else emptyList()
        return when(status) {
            401->Check("Key rejected by the endpoint.",health="Rejected",source=endpoint,note=availability())
            403->Check("Access denied by endpoint or network policy.",health="Access denied",source=endpoint,note=availability())
            402->Check("Provider reported balance or payment restriction.",health="Payment restriction",source=endpoint,note=availability())
            429->Check("Rate limited. Try again later.",health="Rate limited",metrics=metrics,source=endpoint,note=availability())
            else->Check("Unexpected provider response.",health="Unavailable",source=endpoint,note=availability())
        }
    }
    fun check(raw: ByteArray): Check {
        if (raw.size !in 12..500 || raw.any { it.toInt() !in 33..126 }) return Check("Enter a complete key without spaces.",health="Invalid format",note=availability())
        var connection: HttpsURLConnection? = null
        val key=raw.decodeToString()
        val base=try {
            val c = (URL(endpoint).openConnection(Proxy.NO_PROXY) as HttpsURLConnection).also { connection=it }
            c.instanceFollowRedirects=false
            c.useCaches=false
            c.requestMethod="GET"
            c.connectTimeout=6000
            c.readTimeout=6000
            c.setRequestProperty("Accept","application/json")
            c.setRequestProperty(header,headerValue(key))
            val status=c.responseCode
            val now=System.currentTimeMillis()
            val headers=c.headerFields.entries.mapNotNull {(k,v)->if(k!=null&&v!=null&&v.size==1)k.lowercase(Locale.ROOT) to v.first() else null}.toMap()
            if(status in 200..299) c.inputStream.use { stream ->
                val chunks=java.io.ByteArrayOutputStream()
                val block=ByteArray(8192)
                while(true) {
                    val n=stream.read(block)
                    if(n<0) break
                    if(chunks.size()+n>4_194_304) return Check("Provider response is too large.",source=endpoint,note=availability())
                    chunks.write(block,0,n)
                }
                parseResponse(chunks.toString("UTF-8"),key,headers,now)
            } else failure(status,headers,now)
        } catch(_:java.net.SocketTimeoutException) { Check("Provider connection timed out.",source=endpoint,note=availability()) }
          catch(_:Exception) { Check("Could not complete a secure provider check.",source=endpoint,note=availability()) }
          finally { connection?.disconnect() }
        // No fallback to another key/provider. For these two services only, the vendor
        // explicitly documents get_balance as a free read. Never invoke generation tools.
        if(this in listOf(AIRFORCE,NARAROUTER) && base.health in listOf("Catalog only","Metadata accessible")) {
            return BalanceRead.read(this,key,base)
        }
        return base
    }
}
