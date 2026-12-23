package com.ntk.apitester

import org.json.JSONObject
import java.net.Proxy
import java.net.URL
import javax.net.ssl.HttpsURLConnection

data class Check(val status:String,val models:List<String>?=null)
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

    // Parse only bounded public metadata, never store arbitrary response bodies or key strings.
    internal fun parseResponse(body:String,key:String):Check {
        val obj=JSONObject(body)
        if(this==OPENROUTER) {
            return if(obj.optJSONObject("data")!=null) Check("Key authenticated. Model access not checked.")
            else Check("Provider did not confirm key access.")
        }
        val rows=obj.optJSONArray(rowsField) ?: return Check("Provider did not return a model list.")
        val names=buildList {
            for(i in 0 until minOf(rows.length(),1000)) {
                val name=rows.optJSONObject(i)?.optString(idField) ?: continue
                if(name.length in 1..160 && name.all { it.code in 33..126 } && !name.contains(key)) add(name)
            }
        }.distinct()
        return if(this==AIRFORCE) Check("Catalog reachable. Key validity not independently verified.",names)
        else Check("Connection works. No generation tested.",names)
    }
    fun check(raw: ByteArray): Check {
        if (raw.size !in 12..500 || raw.any { it.toInt() !in 33..126 }) return Check("Enter a complete key without spaces.")
        var connection: HttpsURLConnection? = null
        return try {
            val c = (URL(endpoint).openConnection(Proxy.NO_PROXY) as HttpsURLConnection).also { connection=it }
            c.instanceFollowRedirects=false
            c.useCaches=false
            c.requestMethod="GET"
            c.connectTimeout=6000
            c.readTimeout=6000
            c.setRequestProperty("Accept","application/json")
            val key=raw.decodeToString()
            c.setRequestProperty(header,headerValue(key))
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
                        if(chunks.size()+n>4_194_304) return Check("Provider response is too large.")
                        chunks.write(block,0,n)
                    }
                    parseResponse(chunks.toString("UTF-8"),key)
                }
                else -> Check("Unexpected provider response.")
            }
        } catch(_:java.net.SocketTimeoutException) { Check("Provider connection timed out.") }
          catch(_:Exception) { Check("Could not complete a secure provider check.") }
          finally { connection?.disconnect() }
    }
}
