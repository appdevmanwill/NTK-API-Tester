package com.ntk.apitester

import org.json.JSONObject
import org.json.JSONArray
import java.time.Instant
import java.time.ZoneOffset
import java.time.DayOfWeek
import java.time.temporal.TemporalAdjusters

data class QuotaMetric(
    val label:String, val scope:String, val unit:String,
    val used:Double?=null, val limit:Double?=null, val remaining:Double?=null,
    val resetUnixMs:Long?=null
)
data class QuotaSnapshot(
    val credentialId:Long, val timeUnixMs:Long, val health:String,
    val metrics:List<QuotaMetric>, val source:String, val note:String
)

internal object Quota {
    const val MAX_SNAPSHOTS=10000
    private const val MAX_TIME=253402300799999L
    fun number(v:Any?):Double?=(v as? Number)?.toDouble()?.takeIf { it.isFinite() && it>=0 }
    fun signedNumber(v:Any?):Double?=(v as? Number)?.toDouble()?.takeIf { it.isFinite() }
    private fun validText(v:String,max:Int)=v.isNotEmpty() && v.codePointCount(0,v.length)<=max && v.none { Character.isISOControl(it) }
    private fun field(o:JSONObject,k:String,max:Int):String=(o.get(k) as? String)?.also { require(validText(it,max)) } ?: error("Invalid snapshot field")
    private fun id(o:JSONObject,k:String,max:Long):Long {
        val n=o.get(k)
        require(n is Int || n is Long)
        return (n as Number).toLong().also { require(it in 1..max) }
    }
    fun metricsJson(metrics:List<QuotaMetric>):JSONArray=JSONArray().apply {
        require(metrics.size<=16)
        metrics.forEach { m ->
            require(validText(m.label,100)&&validText(m.scope,100)&&validText(m.unit,32))
            val obj=JSONObject().put("label",m.label).put("scope",m.scope).put("unit",m.unit)
            listOf("used" to m.used,"limit" to m.limit,"remaining" to m.remaining).forEach { (k,v)-> if(v!=null){ require((if(k=="remaining")signedNumber(v) else number(v))!=null); obj.put(k,v) } }
            m.resetUnixMs?.let { require(it in 1..MAX_TIME); obj.put("resetUnixMs",it) }
            require(m.used!=null||m.limit!=null||m.remaining!=null||m.resetUnixMs!=null)
            put(obj)
        }
    }
    fun parseMetrics(rows:JSONArray):List<QuotaMetric> {
        require(rows.length()<=16)
        return (0 until rows.length()).map { i ->
            val o=rows.getJSONObject(i)
            fun num(k:String)=if(!o.has(k)||o.isNull(k)) null else (if(k=="remaining")signedNumber(o.get(k)) else number(o.get(k)))?:error("Invalid metric")
            val m=QuotaMetric(field(o,"label",100),field(o,"scope",100),field(o,"unit",32),
                num("used"),num("limit"),num("remaining"),if(!o.has("resetUnixMs")||o.isNull("resetUnixMs")) null else id(o,"resetUnixMs",MAX_TIME))
            require(m.used!=null||m.limit!=null||m.remaining!=null||m.resetUnixMs!=null); m
        }
    }
    fun snapshotJson(s:QuotaSnapshot):JSONObject {
        require(s.credentialId in 1..2147483647 && s.timeUnixMs in 1..MAX_TIME)
        require(validText(s.health,160)&&validText(s.source,160)&&validText(s.note,500))
        return JSONObject().put("credentialId",s.credentialId).put("timeUnixMs",s.timeUnixMs)
            .put("health",s.health).put("metrics",metricsJson(s.metrics)).put("source",s.source).put("note",s.note)
    }
    fun parseSnapshot(o:JSONObject):QuotaSnapshot=QuotaSnapshot(
        id(o,"credentialId",2147483647),id(o,"timeUnixMs",MAX_TIME),field(o,"health",160),
        parseMetrics(o.getJSONArray("metrics")),field(o,"source",160),field(o,"note",500)
    )
    fun resetAt(interval:String,now:Long):Long?=runCatching {
        val day=Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC).toLocalDate()
        val next=when(interval) {
            "daily" -> day.plusDays(1)
            "weekly" -> day.with(TemporalAdjusters.next(DayOfWeek.MONDAY))
            "monthly" -> day.withDayOfMonth(1).plusMonths(1)
            else -> return null
        }
        next.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    }.getOrNull()
    fun instant(value:Any?):Long?=(value as? String)?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }?.takeIf { it in 1..MAX_TIME }
    // Groq documents composite relative durations. Do not interpret an ambiguous
    // bare number as Unix seconds, milliseconds or seconds without provider documentation.
    fun headerReset(text:String?,now:Long):Long? {
        if(text==null || text.length>64) return null
        val regex=Regex("(\\d+(?:\\.\\d+)?)(ms|d|h|m|s)")
        val found=regex.findAll(text).toList()
        if(found.isEmpty()||found.joinToString(""){it.value}!=text) return null
        val ms=found.sumOf { match -> (match.groupValues[1].toDoubleOrNull() ?: return null)*when(match.groupValues[2]) {
            "d"->86400000.0;"h"->3600000.0;"m"->60000.0;"s"->1000.0;else->1.0
        } }
        return if(ms.isFinite() && ms in 0.0..604800000.0) (now+ms.toLong()).takeIf{it in 1..MAX_TIME} else null
    }
    fun rateMetric(label:String,scope:String,unit:String,suffix:String,headers:Map<String,String>,now:Long):QuotaMetric? {
        fun value(k:String)=headers[k]?.toDoubleOrNull()?.takeIf { it.isFinite()&&it>=0 }
        val max=value("x-ratelimit-limit-"+suffix)
        val left=value("x-ratelimit-remaining-"+suffix)
        val reset=headerReset(headers["x-ratelimit-reset-"+suffix],now)
        return if(max==null&&left==null&&reset==null) null else QuotaMetric(label,scope,unit,
            used=if(max!=null&&left!=null&&left<=max)max-left else null,limit=max,remaining=left,resetUnixMs=reset)
    }
    fun router(data:JSONObject,now:Long):Pair<List<QuotaMetric>,String> {
        val metrics=mutableListOf<QuotaMetric>()
        fun n(key:String)=number(data.opt(key))
        for((k,l) in listOf("usage_daily" to "Daily spend","usage_weekly" to "Weekly spend","usage_monthly" to "Monthly spend","usage" to "Lifetime spend")){
            n(k)?.let{metrics.add(QuotaMetric(l,"Key","USD",used=it))}
        }
        val interval=(data.opt("limit_reset") as? String)?.takeIf{it in listOf("daily","weekly","monthly")}
        val cap=n("limit"); val left=n("limit_remaining")
        if(cap!=null||left!=null) metrics.add(QuotaMetric("Key spending cap"+(interval?.let{" ($it)"}?:""),"Key","USD",limit=cap,remaining=left,resetUnixMs=interval?.let{resetAt(it,now)}))
        data.optJSONObject("effective_budget")?.let { b ->
            val scope=(b.opt("scope") as? String)?.takeIf{it in listOf("workspace_default_member","workspace_default_key","member","api_key","workspace","key_limit") }?.replace('_',' ') ?: "Provider enforced scope"
            val used=number(b.opt("spend_usd"));val limit=number(b.opt("limit_usd"));val remain=signedNumber(b.opt("remaining_usd"));val reset=instant(b.opt("resets_at"))
            if(used!=null||limit!=null||remain!=null||reset!=null)metrics.add(QuotaMetric("Effective enforced budget",scope,"USD",used,limit,remain,reset))
        }
        data.optJSONObject("free_model_daily_requests")?.let { d ->
            val used=number(d.opt("used"));val limit=number(d.opt("limit"));val remain=number(d.opt("remaining"))
            if(used!=null||limit!=null||remain!=null) metrics.add(QuotaMetric("Free-model daily requests","Account policy (not a per-key cap)","requests",used,limit,remain,resetAt("daily",now)))
        }
        val capNote=if(data.has("limit")&&data.isNull("limit")) " No individual key spending cap reported." else ""
        val tier=when(data.opt("is_free_tier")) { true->" Free tier: provider says no previous credit purchase.";false->" Provider reports previous credit purchase.";else->"" }
        return metrics to ("Spend and caps are not account credit balance. Free-model allowance may be shared or exempt. UTC reset boundaries; times displayed in device local time."+capNote+tier)
    }
}

