package com.ntk.apitester

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private fun local(uri:Uri):Boolean {
    if(uri.scheme!="content")return false
    return when(uri.authority){
        "com.android.providers.downloads.documents" -> true
        "com.android.externalstorage.documents" ->
            runCatching{android.provider.DocumentsContract.getDocumentId(uri).startsWith("primary:")}.getOrDefault(false)
        else -> false
    }
}
private fun pick(save:Boolean)=Intent(if(save)Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT).apply{
    addCategory(Intent.CATEGORY_OPENABLE)
    putExtra(Intent.EXTRA_LOCAL_ONLY,true)
    type=if(save)"application/octet-stream" else "*/*"
    if(save)putExtra(Intent.EXTRA_TITLE,"NTK-API-Tester.ntkbackup")
}
@Composable fun BackupControls(vault:Vault,mode:String,onRestored:(String)->Unit){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var working by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var dialog by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var blob by remember { mutableStateOf<ByteArray?>(null) }
    var file by remember { mutableStateOf<ByteArray?>(null) }
    var kind by remember { mutableStateOf(TransferEnvelope.Kind.ENCRYPTED) }
    val save=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
        val ready=blob;blob=null
        val uri=result.data?.data
        if(ready!=null&&result.resultCode==Activity.RESULT_OK&&uri!=null&&local(uri)){
            working=true
            scope.launch {
                val ok=withContext(Dispatchers.IO){
                    try { context.contentResolver.openOutputStream(uri,"wt")?.use{it.write(ready)}!=null }
                    catch(_:Exception){false}finally{ready.fill(0)}
                }
                working=false;message=if(ok)"Backup written to your chosen local folder." else "Could not write the backup. Remove any incomplete file."
            }
        }else{
            ready?.fill(0);working=false
            message=if(uri!=null)"Choose the system Downloads or internal storage folder, not a cloud provider." else "Backup cancelled."
        }
    }
    val open=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
        val uri=result.data?.data
        if(result.resultCode==Activity.RESULT_OK&&uri!=null&&local(uri)){
            working=true
            scope.launch{
                val data=withContext(Dispatchers.IO){
                    runCatching { context.contentResolver.openInputStream(uri)?.use(TransferEnvelope::read) }.getOrNull()
                }
                working=false
                if(data==null){message="Could not read that local backup.";return@launch}
                try{kind=TransferEnvelope.kind(data);file=data;dialog="restore"}
                catch(_:Exception){data.fill(0);message="Unrecognized backup or file too large."}
            }
        }else if(uri!=null)message="Choose a backup in system Downloads or internal storage."
    }
    fun dismiss(){
        dialog="";pass="";confirm="";file?.fill(0);file=null
    }
    fun execute(){
        val password=pass;val chosen=kind;val restore=dialog=="restore"
        val archive=file;file=null;dialog="";pass="";confirm="";working=true
        scope.launch{
            if(restore){
                val outcome=withContext(Dispatchers.IO){
                    try{
                        check(archive!=null)
                        val json=TransferEnvelope.decode(archive,chosen,password)
                        val data=try{TransferWorkspace.decode(json)}finally{json.fill(0)}
                        TransferWorkspace.restore(vault,data)
                        data.appearance
                    }catch(_:Exception){null}finally{archive?.fill(0)}
                }
                working=false
                if(outcome!=null){onRestored(outcome);message="Workspace restored on this device."}
                else message="Restore failed. Check the file and passphrase. Restore needs an empty workspace. Nothing was overwritten."
            }else{
                blob=withContext(Dispatchers.IO){
                    try{
                        val json=TransferWorkspace.encode(vault,mode.lowercase())
                        try{TransferEnvelope.encode(json,chosen,password)}finally{json.fill(0)}
                    }catch(_:Exception){null}
                }
                if(blob!=null){
                    try{save.launch(pick(true))}
                    catch(_:Exception){blob?.fill(0);blob=null;working=false;message="Could not open a local file picker."}
                }else{working=false;message="Backup could not be prepared. Check the workspace and size limit."}
            }
        }
    }
    DisposableEffect(Unit){onDispose{file?.fill(0);blob?.fill(0)}}
    Text("Backups are saved to a local folder you select. This does not sync. Restore works only into an empty workspace.")
    Button(enabled=!working,onClick={kind=TransferEnvelope.Kind.ENCRYPTED;dialog="export"}){Text("Create encrypted backup")}
    OutlinedButton(enabled=!working,onClick={kind=TransferEnvelope.Kind.PLAIN;dialog="export"}){Text("Create unencrypted backup")}
    OutlinedButton(enabled=!working,onClick={try{open.launch(pick(false))}catch(_:Exception){message="Could not open a local file picker."}}){Text("Restore from local file")}
    if(message.isNotBlank())Text(message,style=MaterialTheme.typography.bodyMedium)
    if(dialog.isNotBlank()){
        val exporting=dialog=="export"
        val plain=kind==TransferEnvelope.Kind.PLAIN
        val acceptable=plain || runCatching{TransferEnvelope.validatePassphrase(pass)}.isSuccess&&(!exporting||pass==confirm)
        AlertDialog(onDismissRequest=::dismiss,title={Text(if(exporting)if(plain)"Export unencrypted?" else "Encrypt your backup" else if(plain)"Restore unencrypted file?" else "Unlock your backup")},text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(if(plain)"Anyone with an unencrypted backup can read and use its API keys. Store it privately. This does not change encryption in the app."
                 else if(exporting)"Use a unique passphrase of at least 12 characters. Keep it safe; it cannot be recovered."
                 else "Enter the exact passphrase used to create this backup.")
                if(!exporting)Text("Current data will not be overwritten. You need an empty workspace.")
                if(!plain){
                    OutlinedTextField(pass,{pass=it},label={Text("Backup passphrase")},singleLine=true,visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password))
                    if(exporting)OutlinedTextField(confirm,{confirm=it},label={Text("Confirm passphrase")},singleLine=true,visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password))
                }
            }
        },confirmButton={TextButton(enabled=acceptable,onClick=::execute){Text(if(exporting)if(plain)"Continue without encryption" else "Choose where to save" else "Confirm restore")}},
        dismissButton={TextButton(onClick=::dismiss){Text("Cancel")}})
    }
}
