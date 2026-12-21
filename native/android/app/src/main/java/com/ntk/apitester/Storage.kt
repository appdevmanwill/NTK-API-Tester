package com.ntk.apitester

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Project(val id: Long, val title: String, val description: String)
data class ApiKey(val id: Long, val label: String, val provider: String, val project: Long)
data class History(val label: String, val status: String, val time: Long)

class Vault(context: Context, private val alias:String="ntk-api-tester-local-vault-v1"): SQLiteOpenHelper(context,"workspace.db",null,3) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE projects(id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL)")
        db.execSQL("CREATE TABLE credentials(id INTEGER PRIMARY KEY, label TEXT NOT NULL, provider TEXT NOT NULL, project INTEGER REFERENCES projects(id) ON DELETE SET NULL, nonce BLOB NOT NULL, encrypted BLOB NOT NULL)")
        db.execSQL("CREATE TABLE history(id INTEGER PRIMARY KEY, label TEXT NOT NULL, status TEXT NOT NULL, moment INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'connection', model_count INTEGER NOT NULL DEFAULT 0, credential INTEGER REFERENCES credentials(id) ON DELETE SET NULL)")
        db.execSQL("CREATE TABLE models(credential INTEGER NOT NULL REFERENCES credentials(id) ON DELETE CASCADE, name TEXT NOT NULL, PRIMARY KEY(credential,name))")
    }
    override fun onConfigure(db: SQLiteDatabase) { db.setForeignKeyConstraintsEnabled(true) }
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) {
        if(old==1) db.execSQL("ALTER TABLE history ADD COLUMN credential INTEGER REFERENCES credentials(id) ON DELETE SET NULL")
        if(old<3 && new==3) {
            db.execSQL("ALTER TABLE history ADD COLUMN kind TEXT NOT NULL DEFAULT 'connection'")
            db.execSQL("ALTER TABLE history ADD COLUMN model_count INTEGER NOT NULL DEFAULT 0")
            db.execSQL("UPDATE history SET kind='practice' WHERE label='No-key practice'")
        }
        else error("Unsupported database version")
    }
    fun latestByKey()=readableDatabase.rawQuery(
        "SELECT h.credential,h.label,h.status,h.moment FROM history h WHERE h.id IN (SELECT MAX(id) FROM history WHERE credential IS NOT NULL GROUP BY credential)",null
    ).use { c -> buildMap { while(c.moveToNext()) put(c.getLong(0),History(c.getString(1),c.getString(2),c.getLong(3))) } }
    fun projects() = readableDatabase.rawQuery("SELECT id,title,description FROM projects ORDER BY id DESC",null).use { c ->
        buildList { while(c.moveToNext()) add(Project(c.getLong(0),c.getString(1),c.getString(2))) }
    }
    fun addProject(title:String, description:String) {
        writableDatabase.insertOrThrow("projects", null, ContentValues().apply { put("title",title); put("description",description) })
    }
    fun keys() = readableDatabase.rawQuery("SELECT id,label,provider,project FROM credentials ORDER BY id DESC",null).use { c ->
        buildList { while(c.moveToNext()) add(ApiKey(c.getLong(0),c.getString(1),c.getString(2),c.getLong(3))) }
    }
    fun history() = readableDatabase.rawQuery("SELECT label,status,moment FROM history ORDER BY id DESC LIMIT 200",null).use { c ->
        buildList { while(c.moveToNext()) add(History(c.getString(0),c.getString(1),c.getLong(2))) }
    }
    fun checkCount() = readableDatabase.rawQuery("SELECT COUNT(*) FROM history WHERE kind='connection'",null).use { c -> c.moveToFirst(); c.getInt(0) }
    fun models() = readableDatabase.rawQuery("SELECT DISTINCT name FROM models ORDER BY name",null).use { c ->
        buildList { while(c.moveToNext()) add(c.getString(0)) }
    }

    private fun secret(create: Boolean):SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias,null) as? SecretKey)?.let { return it }
        check(create) { "Missing device key" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        }.generateKey()
    }
    fun saveKey(label:String, provider:String, project:Long, key:String, restoredId:Long?=null) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE,secret(true)) }
        val raw = key.encodeToByteArray()
        try {
            val encrypted = cipher.doFinal(raw)
            writableDatabase.insertOrThrow("credentials",null, ContentValues().apply {
                restoredId?.let { put("id",it) }; put("label",label); put("provider",provider); if(project>0) put("project",project)
                put("nonce",cipher.iv); put("encrypted",encrypted)
            })
        } finally { raw.fill(0) }
    }
    fun readKey(id:Long) = readableDatabase.rawQuery("SELECT nonce,encrypted FROM credentials WHERE id=?", arrayOf(id.toString())).use { c ->
        check(c.moveToFirst())
        Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE,secret(false),GCMParameterSpec(128,c.getBlob(0))) }.doFinal(c.getBlob(1))
    }
    fun removeKey(id:Long) { writableDatabase.delete("credentials","id=?",arrayOf(id.toString())) }
    fun moveKey(id:Long, project:Long) {
        writableDatabase.update("credentials",ContentValues().apply {
            if(project>0) put("project",project) else putNull("project")
        },"id=?",arrayOf(id.toString()))
    }
    fun record(label:String, result:Check, credential:Long?=null) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.insertOrThrow("history",null,ContentValues().apply {
                put("label",label); put("status",result.status); put("moment",System.currentTimeMillis()); put("kind",if(label=="No-key practice" && credential==null) "practice" else "connection"); put("model_count",result.models?.size?:0); if(credential != null) put("credential",credential)
            })
            if(credential != null && result.models != null) {
                db.delete("models","credential=?",arrayOf(credential.toString()))
                result.models.distinct().forEach { model -> db.insertOrThrow("models",null,ContentValues().apply { put("credential",credential); put("name",model) }) }
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
}



