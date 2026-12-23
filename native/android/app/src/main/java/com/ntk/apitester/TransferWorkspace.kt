package com.ntk.apitester

import android.content.ContentValues
import org.json.JSONArray
import org.json.JSONObject

object TransferWorkspace {
    data class Project(val id:Int,val title:String,val description:String)
    data class Key(val id:Int,val label:String,val provider:String,val project:Int?,val secret:String)
    data class Event(val kind:String,val label:String,val status:String,val time:Long,val key:Int?,val count:Int)
    data class Model(val key:Int,val name:String)
    data class Data(val appearance:String,val projects:List<Project>,val keys:List<Key>,val history:List<Event>,val models:List<Model>,val quotaSnapshots:List<QuotaSnapshot> = emptyList())
    private fun str(o:JSONObject,key:String,max:Int,required:Boolean=true,multi:Boolean=false):String {
        val s=o.get(key) as? String ?: error("Invalid backup field")
        require(s.codePointCount(0,s.length)<=max&&(!required||s.isNotEmpty()))
        var i=0
        while(i<s.length){
            val c=s[i]
            val cp=if(Character.isHighSurrogate(c)){
                require(i+1<s.length&&Character.isLowSurrogate(s[i+1]))
                Character.toCodePoint(c,s[++i])
            }else{require(!Character.isLowSurrogate(c));c.code}
            require(!Character.isISOControl(cp)||multi&&cp in listOf(9,10));++i
        }
        return s
    }
    private fun long(o:JSONObject,k:String,min:Long,max:Long):Long{
        val n=o.get(k)
        require(n is Int||n is Long)
        return (n as Number).toLong().also{require(it in min..max)}
    }
    private fun id(o:JSONObject,k:String):Int=long(o,k,1,2147483647).toInt()
    private fun ref(o:JSONObject,k:String):Int?=if(o.get(k)===JSONObject.NULL)null else id(o,k)
    private fun <T> rows(o:JSONObject,field:String,limit:Int,map:(JSONObject)->T):List<T>{
        val a=o.getJSONArray(field);require(a.length()<=limit)
        return (0 until a.length()).map{map(a.getJSONObject(it))}
    }
    fun decode(bytes:ByteArray):Data {
        val text=bytes.decodeToString(throwOnInvalidSequence=true)
        var depth=0;var quoted=false;var escaped=false
        for(c in text){
            if(quoted){
                if(escaped)escaped=false else if(c=='\\')escaped=true else if(c=='"')quoted=false
            }else if(c=='"')quoted=true else if(c=='{'||c=='['){require(++depth<=12)}
            else if(c=='}'||c==']'){require(--depth>=0)}
        }
        require(depth==0&&!quoted)
        val t=org.json.JSONTokener(text)
        val root=t.nextValue() as? JSONObject ?: error("Invalid backup")
        require(t.nextClean()=='\u0000')
        require(long(root,"schema",1,1)==1L)
        val appearance=str(root,"appearance",6);require(appearance in listOf("system","light","dark"))
        val projects=rows(root,"projects",2000){Project(id(it,"id"),str(it,"title",100),str(it,"description",500,false,true))}
        val ps=projects.map{it.id}.toSet();require(ps.size==projects.size)
        val keys=rows(root,"keys",2000){
            val key=Key(id(it,"id"),str(it,"label",160),str(it,"provider",64),ref(it,"projectId"),str(it,"secret",4096))
            require(key.project==null||key.project in ps)
            require(key.secret.encodeToByteArray().size in 1..4096)
            key
        }
        val ks=keys.map{it.id}.toSet();require(ks.size==keys.size)
        val history=rows(root,"history",10000){
            val h=Event(str(it,"kind",10),str(it,"label",160),str(it,"status",160),long(it,"timeUnixMs",0,253402300799999),ref(it,"credentialId"),long(it,"modelCount",0,100000).toInt())
            require(h.kind in listOf("practice","connection")&&(h.key==null||h.key in ks));h
        }
        val models=rows(root,"models",10000){Model(id(it,"credentialId"),str(it,"name",256)).also { m->require(m.key in ks) }}
        require(models.distinct().size==models.size)
        val snapshots=if(root.has("quotaSnapshots"))rows(root,"quotaSnapshots",Quota.MAX_SNAPSHOTS){
            Quota.parseSnapshot(it).also { s->require(s.credentialId.toInt() in ks) }
        }else emptyList()
        return Data(appearance,projects,keys,history,models,snapshots)
    }
    private fun ob(vararg kv:Pair<String,Any?>)=JSONObject().apply{kv.forEach { (k,v)->put(k,v?:JSONObject.NULL) }}
    private fun <T> table(rows:List<T>,fn:(T)->JSONObject)=JSONArray().apply { rows.forEach { put(fn(it)) } }
    fun encode(vault:Vault,appearance:String):ByteArray {
        val db=vault.readableDatabase;db.beginTransactionNonExclusive()
        try{
            val p=vault.projects().sortedBy{it.id};val k=vault.keys().sortedBy{it.id}
            require(p.size<=2000&&k.size<=2000)
            val history=db.rawQuery("SELECT label,status,moment,credential,kind,model_count FROM history ORDER BY id LIMIT 10001",null).use{c->
                buildList{while(c.moveToNext())add(ob("label" to c.getString(0),"status" to c.getString(1),"timeUnixMs" to c.getLong(2),"credentialId" to if(c.isNull(3))null else c.getLong(3),"kind" to c.getString(4),"modelCount" to c.getInt(5)))}
            }
            val models=db.rawQuery("SELECT credential,name FROM models ORDER BY credential,name LIMIT 10001",null).use{c->
                buildList{while(c.moveToNext())add(ob("credentialId" to c.getLong(0),"name" to c.getString(1)))}
            }
            require(history.size<=10000&&models.size<=10000)
            val root=ob("schema" to 1,"appearance" to appearance,
                "projects" to table(p){ob("id" to it.id,"title" to it.title,"description" to it.description)},
                "keys" to table(k){row->
                    val raw=vault.readKey(row.id)
                    try{ob("id" to row.id,"label" to row.label,"provider" to row.provider,"projectId" to row.project.takeIf{it>0},"secret" to raw.decodeToString(throwOnInvalidSequence=true))}
                    finally{raw.fill(0)}
                },
                "history" to table(history){it},"models" to table(models){it})
            val snapshots=vault.allQuotaSnapshots()
            require(snapshots.size<=Quota.MAX_SNAPSHOTS)
            if(snapshots.isNotEmpty())root.put("quotaSnapshots",table(snapshots){Quota.snapshotJson(it)})
            val result=root.toString().encodeToByteArray()
            try{decode(result)}catch(e:Exception){result.fill(0);throw e}
            db.setTransactionSuccessful()
            return result
        }finally{db.endTransaction()}
    }
    fun restore(vault:Vault,data:Data){
        val db=vault.writableDatabase;db.beginTransaction()
        try{
            require(listOf("projects","credentials","history","models","quota_snapshots").all{t->db.rawQuery("SELECT 1 FROM "+t+" LIMIT 1",null).use{!it.moveToFirst()}})
            data.projects.forEach{p->db.insertOrThrow("projects",null,ContentValues().apply{put("id",p.id);put("title",p.title);put("description",p.description)})}
            data.keys.forEach{k->vault.saveKey(k.label,k.provider,k.project?.toLong()?:0,k.secret,k.id.toLong())}
            data.history.forEach{h->db.insertOrThrow("history",null,ContentValues().apply{
                put("label",h.label);put("status",h.status);put("moment",h.time);put("kind",h.kind);put("model_count",h.count);h.key?.let{put("credential",it)}
            })}
            data.models.forEach{m->db.insertOrThrow("models",null,ContentValues().apply{put("credential",m.key);put("name",m.name)})}
            data.quotaSnapshots.forEach{vault.insertQuota(db,it)}
            db.setTransactionSuccessful()
        }finally{db.endTransaction()}
    }
}


