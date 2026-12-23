package com.ntk.apitester

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.content.ContextWrapper
import android.os.Bundle

// Operates in an isolated database, never in the user's active workspace.
class PreviewVerification : Instrumentation() {
    private var seedUi=false
    override fun onCreate(arguments: Bundle?) { seedUi=arguments?.getString("seedUi")=="yes"; super.onCreate(arguments); start() }
    override fun onStart() {
        val result=Bundle()
        try {
            val testContext=object:ContextWrapper(targetContext) {
                override fun openOrCreateDatabase(name:String, mode:Int, factory:android.database.sqlite.SQLiteDatabase.CursorFactory?, errorHandler:android.database.DatabaseErrorHandler?):android.database.sqlite.SQLiteDatabase {
                    return baseContext.openOrCreateDatabase("qa-$name",mode,factory,errorHandler)
                }
                override fun getDatabasePath(name:String)=baseContext.getDatabasePath("qa-$name")
            }
            val name="QA "+System.nanoTime()
            val fake="dummy-android-qa-only-key"
            val id=Vault(testContext,"ntk-api-tester-test-fixture-v1").use { v ->
                v.addProject(name,"Sample project");
                val p=v.projects().first{it.title==name}
                v.saveKey(name,"Groq",p.id,fake)
                v.keys().first{it.label==name}.id
            }
            Vault(testContext,"ntk-api-tester-test-fixture-v1").use { v ->
                val p=v.projects().first{it.title==name}
                val row=v.keys().first{it.id==id}
                check(p.id==row.project)
                val raw=v.readKey(id)
                try { check(raw.decodeToString()==fake) } finally { raw.fill(0) }
                v.readableDatabase.rawQuery("SELECT encrypted FROM credentials WHERE id=?",arrayOf(id.toString())).use { c ->
                    check(c.moveToFirst()); check(!c.getBlob(0).decodeToString().contains(fake))
                }
                v.record(name,Check("Sample check",listOf("sample-model")),id)
                check(v.models().contains("sample-model")); check(v.latestByKey()[id]?.status=="Sample check")
                check(v.history().any{it.label==name && it.status=="Sample check"})
                v.moveKey(id,0L)
                check(v.keys().first{it.id==id}.project==0L)
                v.removeKey(id)
                check(v.keys().none{it.id==id} && !v.models().contains("sample-model"))
                check(Provider.entries.size==7)
                for(provider in Provider.entries) {
                    check(provider.endpoint.startsWith("https://"))
                    check(provider.check("x".encodeToByteArray()).status=="Enter a complete key without spaces.")
                    check(provider.headerValue(fake)==if(provider==Provider.GEMINI)fake else "Bearer $fake")
                    val body=when(provider) {
                        Provider.OPENROUTER -> """{"data":{"label":"test"}}"""
                        Provider.GEMINI,Provider.COHERE -> """{"models":[{"name":"sample-model"},{"name":"$fake"}]}"""
                        else -> """{"data":[{"id":"sample-model"},{"id":"$fake"}]}"""
                    }
                    val checked=provider.parseResponse(body,fake)
                    if(provider==Provider.OPENROUTER) check(checked.status.startsWith("Key authenticated")&&checked.models==null)
                    else check(checked.models==listOf("sample-model"))
                    if(provider==Provider.AIRFORCE) check(checked.status.contains("not independently verified"))
                    v.saveKey(name+" "+provider.title,provider.title,p.id,fake)
                    val providerKey=v.keys().first{it.label==name+" "+provider.title}
                    check(providerKey.provider==provider.title)
                    val bytes=v.readKey(providerKey.id)
                    try { check(bytes.decodeToString()==fake) } finally { bytes.fill(0) }
                    val exported=TransferWorkspace.decode(TransferWorkspace.encode(v,"dark"))
                    check(exported.keys.any { it.provider==provider.title && it.label==providerKey.label && it.secret==fake })
                    v.removeKey(providerKey.id)
                }
            }
            val observed=1700000000000L
            val router=Provider.OPENROUTER.parseResponse("""{"data":{"usage":7.5,"usage_daily":1.25,"usage_weekly":2,"usage_monthly":4,"limit":10,"limit_reset":"monthly","limit_remaining":6,"effective_budget":{"scope":"workspace","limit_usd":10,"spend_usd":12,"remaining_usd":-2,"resets_at":"2024-01-01T00:00:00Z"},"free_model_daily_requests":{"used":50,"limit":50,"remaining":0},"is_free_tier":true}}""",fake,now=observed)
            check(router.health=="Authenticated")
            check(router.metrics.first{it.label=="Daily spend"}.used==1.25)
            check(router.metrics.first{it.label=="Effective enforced budget"}.remaining==-2.0)
            check(router.metrics.first{it.label=="Free-model daily requests"}.remaining==0.0)
            check(router.metrics.first{it.label.startsWith("Key spending cap")}.resetUnixMs==1701388800000L)
            val nullCap=Provider.OPENROUTER.parseResponse("""{"data":{"limit":null,"limit_remaining":null,"usage":0}}""",fake,now=observed)
            check(nullCap.note.contains("No individual key spending cap") && nullCap.metrics.size==1 && nullCap.metrics[0].used==0.0)
            val headers=mapOf("x-ratelimit-limit-requests" to "120","x-ratelimit-remaining-requests" to "0","x-ratelimit-reset-requests" to "2m59.56s",
                "x-ratelimit-limit-tokens" to "500","x-ratelimit-remaining-tokens" to "450","x-ratelimit-reset-tokens" to "7.66s")
            val groq=Provider.GROQ.parseResponse("""{"data":[{"id":"sample"}]}""",fake,headers,observed)
            check(groq.metrics.size==2 && groq.metrics[0].used==120.0 && groq.metrics[0].remaining==0.0)
            check(groq.metrics[0].resetUnixMs==observed+179560L && groq.metrics[1].resetUnixMs==observed+7660L)
            val samba=Provider.SAMBANOVA.parseResponse("""{"data":[{"id":"sample"}]}""",fake,headers+mapOf("x-ratelimit-limit-requests-day" to "1000","x-ratelimit-remaining-requests-day" to "500"),observed)
            check(samba.metrics.size==2 && samba.metrics[1].remaining==500.0)
            check(Provider.GEMINI.parseResponse("""{"models":[]}""",fake).metrics.isEmpty())
            check(Provider.COHERE.parseResponse("""{"models":[]}""",fake).metrics.isEmpty())
            check(BalanceRead.parse(Provider.AIRFORCE,org.json.JSONObject("""{"balance_cents":125}"""),observed).single().remaining==125.0)
            val nara=BalanceRead.parse(Provider.NARAROUTER,org.json.JSONObject("""{"balance":{"total":1000,"held":10,"available":990},"web":{"remaining":9}}"""),observed)
            check(nara.size==4 && nara.last().remaining==9.0 && nara.last().scope.contains("web"))
            check(BalanceRead.parse(Provider.AIRFORCE,org.json.JSONObject("""{"unrecognized":125}"""),observed).isEmpty())
            check(Quota.headerReset("123456",observed)==null)
            val quotaContext=object:ContextWrapper(targetContext) {
                private val prefix="qa-quota-"+System.nanoTime()+"-"
                override fun openOrCreateDatabase(name:String,mode:Int,factory:android.database.sqlite.SQLiteDatabase.CursorFactory?,errorHandler:android.database.DatabaseErrorHandler?)=baseContext.openOrCreateDatabase(prefix+name,mode,factory,errorHandler)
                override fun getDatabasePath(name:String)=baseContext.getDatabasePath(prefix+name)
            }
            Vault(quotaContext,"ntk-api-quota-fixture-v1").use{v->
                v.saveKey("Quota fixture","OpenRouter",0,fake)
                val key=v.keys().first().id
                v.record("Quota fixture",router,key)
                v.record("Quota fixture",Check("Network unavailable",source="Fixture"),key)
                check(v.latestQuotaByKey()[key]?.metrics?.isEmpty()==true)
                check(v.latestQuotaMetricsByKey()[key]?.metrics==router.metrics)
                check(v.quotaHistory(key).size==2)
                val backup=TransferWorkspace.decode(TransferWorkspace.encode(v,"dark"))
                check(backup.quotaSnapshots.size==2)
                check(backup.quotaSnapshots.first().metrics==router.metrics)
                check(backup.quotaSnapshots.last().metrics.isEmpty())
                val fresh=object:ContextWrapper(targetContext){
                    private val prefix="qa-quota-restore-"+System.nanoTime()+"-"
                    override fun openOrCreateDatabase(name:String,mode:Int,factory:android.database.sqlite.SQLiteDatabase.CursorFactory?,errorHandler:android.database.DatabaseErrorHandler?)=baseContext.openOrCreateDatabase(prefix+name,mode,factory,errorHandler)
                    override fun getDatabasePath(name:String)=baseContext.getDatabasePath(prefix+name)
                }
                Vault(fresh,"ntk-api-quota-fixture-restore-v1").use{dest->
                    TransferWorkspace.restore(dest,backup)
                    check(dest.allQuotaSnapshots()==backup.quotaSnapshots)
                    check(TransferWorkspace.decode(TransferWorkspace.encode(dest,"dark"))==backup)
                }
                v.removeKey(key)
                check(v.quotaHistory(key).isEmpty())
            }
            val sample="{\"schema\":1,\"appearance\":\"dark\",\"projects\":[{\"id\":1,\"title\":\"Fixture\",\"description\":\"\"}],\"keys\":[{\"id\":4,\"label\":\"Fixture\",\"provider\":\"Groq\",\"projectId\":1,\"secret\":\"dummy-key-only\"}],\"history\":[{\"kind\":\"connection\",\"label\":\"Fixture\",\"status\":\"Checked\",\"timeUnixMs\":123,\"credentialId\":4,\"modelCount\":1}],\"models\":[{\"credentialId\":4,\"name\":\"sample-model\"}]}".encodeToByteArray()
            val pass="long fixture 🗝 pass"
            val encrypted=TransferEnvelope.encode(sample,TransferEnvelope.Kind.ENCRYPTED,pass)
            check(!encrypted.decodeToString().contains("dummy-key-only"))
            check(TransferEnvelope.decode(encrypted,TransferEnvelope.Kind.ENCRYPTED,pass).contentEquals(sample))
            check(runCatching{TransferEnvelope.decode(encrypted,TransferEnvelope.Kind.ENCRYPTED,"wrong fixture value")}.isFailure)
            val changed=encrypted.copyOf();changed[changed.lastIndex]=(changed.last().toInt() xor 1).toByte()
            check(runCatching{TransferEnvelope.decode(changed,TransferEnvelope.Kind.ENCRYPTED,pass)}.isFailure)
            val plain=TransferEnvelope.encode(sample,TransferEnvelope.Kind.PLAIN,"")
            check(TransferEnvelope.kind(plain)==TransferEnvelope.Kind.PLAIN && TransferEnvelope.decode(plain,TransferEnvelope.Kind.PLAIN,"").contentEquals(sample))
            val dest=object:ContextWrapper(targetContext) {
                private val prefix="qa-backup-"+System.nanoTime()+"-"
                override fun openOrCreateDatabase(name:String,mode:Int,factory:android.database.sqlite.SQLiteDatabase.CursorFactory?,errorHandler:android.database.DatabaseErrorHandler?)=baseContext.openOrCreateDatabase(prefix+name,mode,factory,errorHandler)
                override fun getDatabasePath(name:String)=baseContext.getDatabasePath(prefix+name)
            }
            Vault(dest,"ntk-api-backup-fixture-v1").use { v->
                val data=TransferWorkspace.decode(sample)
                TransferWorkspace.restore(v,data)
                check(v.readKey(4).decodeToString()=="dummy-key-only")
                check(TransferWorkspace.decode(TransferWorkspace.encode(v,"dark"))==data)
                check(runCatching{TransferWorkspace.restore(v,data)}.isFailure)
            }
            if(context.assets.list("")?.contains("fixture-encrypted.ntkbackup")==true){
            val cross="Fixture only \u2014 \u1eb9ni \u00e0\u00e0b\u00f2 \uD83D\uDEB2"
            fun sampleFile(name:String)=context.assets.open(name).use(TransferEnvelope::read)
            val sourcePlain=TransferEnvelope.decode(sampleFile("fixture-plain.ntkbackup"),TransferEnvelope.Kind.PLAIN,"")
            val sourceEncrypted=TransferEnvelope.decode(sampleFile("fixture-encrypted.ntkbackup"),TransferEnvelope.Kind.ENCRYPTED,cross)
            check(TransferWorkspace.decode(sourcePlain)==TransferWorkspace.decode(sourceEncrypted))
            check(runCatching{TransferEnvelope.decode(sampleFile("fixture-damaged.ntkbackup"),TransferEnvelope.Kind.ENCRYPTED,cross)}.isFailure)
            val crossData=TransferWorkspace.decode(sourceEncrypted)
            val destCross=object:ContextWrapper(targetContext) {
                private val prefix="qa-cross-"+System.nanoTime()+"-"
                override fun openOrCreateDatabase(name:String,mode:Int,factory:android.database.sqlite.SQLiteDatabase.CursorFactory?,errorHandler:android.database.DatabaseErrorHandler?)=baseContext.openOrCreateDatabase(prefix+name,mode,factory,errorHandler)
                override fun getDatabasePath(name:String)=baseContext.getDatabasePath(prefix+name)
            }
            Vault(destCross,"ntk-api-cross-fixture-v1").use { v->
                TransferWorkspace.restore(v,crossData)
                val exported=TransferWorkspace.encode(v,crossData.appearance)
                val flag=android.util.Base64.NO_WRAP
                result.putString("crossEncrypted",android.util.Base64.encodeToString(TransferEnvelope.encode(exported,TransferEnvelope.Kind.ENCRYPTED,cross),flag))
                result.putString("crossPlain",android.util.Base64.encodeToString(TransferEnvelope.encode(exported,TransferEnvelope.Kind.PLAIN,""),flag))
            }
            }
            if(seedUi){
                check((targetContext.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
                Vault(targetContext).use{v->
                    check(v.keys().isEmpty()&&v.history().isEmpty()&&v.projects().isEmpty())
                    v.saveKey("Usage fixture","OpenRouter",0,fake)
                    val k=v.keys().first()
                    v.record(k.label,router,k.id)
                    v.saveKey("Stale fixture","Groq",0,fake)
                    val stale=v.keys().first()
                    v.record(stale.label,groq,stale.id)
                    v.record(stale.label,Check("Fixture network unavailable",source="Fixture"),stale.id)
                }
            }
            result.putString("stream","PASS: real-usage quota parsing, stale history and snapshot backup; seven provider adapters, metadata parsing, credential storage; transfer persistence and authentication; encrypted/plain transfer, wrong password and tamper rejection, protected restore and nonempty refusal; project reload, credential round trip and ciphertext, history, model persistence, moving and removing keys, local format rejection.\n")
            finish(Activity.RESULT_OK,result)
        } catch(e:Throwable) {
            result.putString("stream","FAIL: "+e.javaClass.simpleName+" "+e.message+"\n")
            finish(Activity.RESULT_CANCELED,result)
        }
    }
}










