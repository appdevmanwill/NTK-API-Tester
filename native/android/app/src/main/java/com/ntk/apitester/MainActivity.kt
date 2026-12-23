package com.ntk.apitester

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

private val pine=Color(0xFF092E27)
private val emerald=Color(0xFF087660)
private val lime=Color(0xFFC7F579)
private val mint=Color(0xFFB8DECC)
private val labels=listOf("Dashboard","API Keys","Providers","Models","Compare","Usage","History","Projects","Settings")

class MainActivity:ComponentActivity() {
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(statusBarStyle = androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
        setContent { Workspace() }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable private fun Workspace() {
    val context=LocalContext.current
    val prefs=remember { context.getSharedPreferences("appearance",0) }
    var mode by remember { mutableStateOf(prefs.getString("theme","System") ?: "System") }
    val dark=mode=="Dark" || mode=="System" && isSystemInDarkTheme()
    val vault=remember { Vault(context) }
    DisposableEffect(vault) { onDispose { vault.close() } }
    val scope=rememberCoroutineScope()
    val snack=remember { SnackbarHostState() }
    var page by rememberSaveable { mutableStateOf("Dashboard") }
    var filter by rememberSaveable { mutableLongStateOf(0L) }
    var demo by rememberSaveable { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }
    var add by remember { mutableStateOf(false) }
    var addProject by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf<ApiKey?>(null) }
    var move by remember { mutableStateOf<ApiKey?>(null) }
    var busy by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    val keys=remember(revision) { vault.keys() }
    val projects=remember(revision) { vault.projects() }
    val history=remember(revision) { vault.history() }
    val lastChecks=remember(revision) { vault.latestByKey() }
    val models=remember(revision) { vault.models() }
    val checkCount=remember(revision) { vault.checkCount() }

    fun feedback(message:String) { scope.launch { snack.showSnackbar(message) } }
    fun visit(destination:String) { page=destination; more=false; filter=0 }
    fun mutation(task:()->Unit, success:String) {
        try { task(); revision++; feedback(success) } catch(_:Exception) { feedback("Could not save this change on this device.") }
    }
    fun check(key:ApiKey) {
        if(busy) return
        busy=true
        scope.launch {
            val result=withContext(Dispatchers.IO) {
                try {
                    val raw=vault.readKey(key.id)
                    try { Provider.entries.first { it.title==key.provider }.check(raw) } finally { raw.fill(0) }
                } catch(_:Exception) { Check("Could not unlock this key on this device.") }
            }
            busy=false
            mutation({ vault.record(key.label,result,key.id) },result.status)
        }
    }
    val colors=if(dark) darkColorScheme(primary=lime,onPrimary=pine,background=Color(0xFF0A1916),surface=Color(0xFF122822),onSurface=Color(0xFFEAF7EC))
        else lightColorScheme(primary=emerald,onPrimary=Color.White,background=Color(0xFFF0F5EF),surface=Color.White,onSurface=Color(0xFF142C24))
    MaterialTheme(colorScheme=colors) {
        Scaffold(containerColor=colors.background, snackbarHost={ SnackbarHost(snack) },
            topBar={
                Surface(color=pine,contentColor=Color.White) {
                    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal=18.dp,vertical=10.dp), verticalAlignment=Alignment.CenterVertically) {
                        Image(painterResource(R.drawable.ntk_key),contentDescription=null,modifier=Modifier.size(45.dp))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text("NTK API Tester",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                            Text("WORKSPACE  /  "+page.uppercase(),style=MaterialTheme.typography.labelSmall,color=mint)
                        }
                        Box {
                            TextButton(onClick={ more=true }) { Text("Menu",color=lime) }
                            DropdownMenu(expanded=more,onDismissRequest={more=false}) {
                                labels.forEach { name -> DropdownMenuItem(text={Text(name)},onClick={visit(name)}) }
                            }
                        }
                    }
                }
            },
            bottomBar={
                NavigationBar(containerColor=colors.surface) {
                    listOf("Dashboard" to "⌂","API Keys" to "◇","History" to "◷","Projects" to "▤").forEach { (name, icon) ->
                        NavigationBarItem(selected=page==name,onClick={visit(name)},icon={Text(icon,style=MaterialTheme.typography.titleLarge)},
                            label={Text(if(name=="Dashboard") "Home" else name)})
                    }
                }
            }
        ) { padding ->
            LazyColumn(Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                when(page) {
                    "Dashboard" -> {
                        item {
                            Column(Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(pine,Color(0xFF175442))),RoundedCornerShape(22.dp)).padding(20.dp),
                                verticalArrangement=Arrangement.spacedBy(10.dp)) {
                                Text("PRIVATE WORKSPACE",color=lime,style=MaterialTheme.typography.labelMedium)
                                Text(if(keys.isEmpty()) "Start with your first API key" else "Your testing workspace",color=Color.White,
                                    style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
                                Text("Connect, check and organize your API keys. Nothing is uploaded to a shared vault.",color=mint)
                                Button(onClick={ add=true },colors=ButtonDefaults.buttonColors(containerColor=lime,contentColor=pine)) { Text("Add an API key") }
                                OutlinedButton(onClick={ demo=true }, border=ButtonDefaults.outlinedButtonBorder(enabled=true),
                                    colors=ButtonDefaults.outlinedButtonColors(contentColor=Color.White)) { Text("Try a no-key demo") }
                            }
                        }
                        item { CardBox("Workspace at a glance","${keys.size} saved keys   •   ${projects.size} projects   •   $checkCount connection checks") }
                        if(demo) item {
                            CardBox("Practice a connection check","Sample result only. This never contacts a provider or uses a real key.") {
                                Button(onClick={ mutation({ vault.record("No-key practice",Check("Sample connection succeeded.")) },"Sample connection succeeded.") }) { Text("Run sample check") }
                            }
                        }
                    }
                    "API Keys" -> {
                        item {
                            Heading("API Keys","Save keys locally and check whether their provider accepts them.")
                            ProjectPicker(projects,filter,{filter=it},"Filter by project","All keys")
                            Button(onClick={add=true}) { Text("Add key") }
                        }
                        val visible=keys.filter { filter==0L || it.project==filter }
                        if(visible.isEmpty()) item { CardBox("No keys yet","Add a key from a supported provider to get started.") }
                        items(visible,key={it.id}) { key ->
                            CardBox(key.label,key.provider+" • "+(projects.find{it.id==key.project}?.title ?: "Unassigned")) {
                                val last=lastChecks[key.id]
                                Text(last?.status ?: "Not checked yet.")
                                if(last!=null) Text("Last checked: "+DateFormat.getDateTimeInstance().format(Date(last.time)),style=MaterialTheme.typography.bodySmall)
                                FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                    if(Provider.entries.any { it.title==key.provider }) Button(enabled=!busy,onClick={ check(key) }) { Text("Check connection") } else Text("Connection checks are not available for this provider on Android.")
                                    TextButton(enabled=!busy,onClick={ move=key }) { Text("Move") }
                                    TextButton(enabled=!busy,onClick={delete=key}) { Text("Remove") }
                                }
                            }
                        }
                    }
                    "Providers" -> {
                        item { Heading("Providers","Start with one supported provider. Checks never generate model output.") }
                        items(Provider.entries) { p ->
                            CardBox(p.title," ${keys.count { it.provider==p.title }} saved keys".trim()) {
                                TextButton(onClick={visit("API Keys")}) { Text("Open API Keys") }
                            }
                        }
                    }
                    "Models" -> {
                        item { Heading("Models","Model IDs discovered in successful checks. This is provider metadata, not proof of generation access.") }
                        if(models.isEmpty()) item { CardBox("No model metadata","Check a saved key from a model-list provider to discover model IDs.") }
                        items(models) { CardBox(it,"Reported by the provider") }
                    }
                    "Compare" -> {
                        item { Heading("Compare","Practice-only comparison. The Android preview does not run live multi-model tests.") }
                        item { CardBox("Sample Model A","Sample latency: 210 ms • Demo only") }
                        item { CardBox("Sample Model B","Sample latency: 320 ms • Demo only") }
                    }
                    "Usage" -> {
                        item { Heading("Usage","Local connection-check activity, not provider billing or token usage.") }
                        item { CardBox("Connection checks",checkCount.toString()) }
                        item { CardBox("Provider quota","Not reported in this Android preview.") }
                    }
                    "History" -> {
                        item { Heading("History","Latest 200 local results. No API key values are stored here.") }
                        if(history.isEmpty()) item { CardBox("No checks yet","Try the no-key demo or check a saved key.") }
                        items(history) { row ->
                            CardBox(row.label,row.status) { Text(DateFormat.getDateTimeInstance().format(Date(row.time)),style=MaterialTheme.typography.bodySmall) }
                        }
                    }
                    "Projects" -> {
                        item {
                            Heading("Projects","Group keys by what you’re working on.")
                            Button(onClick={addProject=true}) { Text("New project") }
                        }
                        if(projects.isEmpty()) item { CardBox("No projects yet","Create a project to organize your API keys.") }
                        items(projects,key={it.id}) { p ->
                            CardBox(p.title,p.description.ifBlank { "No description" }) {
                                Text("${keys.count{it.project==p.id}} saved keys")
                                TextButton(onClick={page="API Keys"; filter=p.id}) { Text("View keys") }
                            }
                        }
                    }
                    "Settings" -> {
                        item { Heading("Settings","Make the workspace yours.") }
                        item { CardBox("Appearance","Choose Light, Dark, or follow this device.") {
                            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                listOf("System","Light","Dark").forEach {
                                    FilterChip(selected=mode==it,onClick={mode=it; prefs.edit().putString("theme",it).apply()},label={Text(it)})
                                }
                            }
                        } }
                        item { CardBox("Backup and restore","Move your workspace using a local backup file.") { BackupControls(vault,mode){ restored -> val next=restored.replaceFirstChar{it.uppercase()}; mode=next; prefs.edit().putString("theme",next).apply(); revision++ } } }
                        item { CardBox("Local storage","This preview opens without sign-in. Keys are protected by Android Keystore. Cloud sync is not available.") }
                    }
                }
            }
        }
        if(add) NewKey(projects,filter,{add=false}) { label,p,project,value ->
            try { vault.saveKey(label,p.title,project,value); add=false; page="API Keys"; revision++; feedback("Key saved on this device."); true }
            catch(_:Exception) { false }
        }
        if(addProject) NewProject({addProject=false}) { name,description ->
            try { vault.addProject(name,description); addProject=false; revision++; feedback("Project created."); true }
            catch(_:Exception) { false }
        }
        delete?.let { key ->
            AlertDialog(onDismissRequest={delete=null},title={Text("Remove saved key?")},text={Text("Remove “${key.label}” from this device. This does not revoke it at the provider.")},
                confirmButton={TextButton(onClick={delete=null; mutation({vault.removeKey(key.id)},"Key removed.")}) { Text("Remove key") }},
                dismissButton={TextButton(onClick={delete=null}) { Text("Cancel") }})
        }
        move?.let { key ->
            var selected by remember(key.id) { mutableLongStateOf(key.project) }
            AlertDialog(onDismissRequest={move=null},title={Text("Move key")},text={ProjectPicker(projects,selected,{selected=it})},
                confirmButton={TextButton(onClick={move=null;mutation({vault.moveKey(key.id,selected)},"Project updated.")}){Text("Save")}},
                dismissButton={TextButton(onClick={move=null}){Text("Cancel")}})
        }
    }
}

@Composable private fun Heading(title:String, subtitle:String) {
    Column(Modifier.padding(bottom=8.dp),verticalArrangement=Arrangement.spacedBy(4.dp)) {
        Text(title,style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
        Text(subtitle,style=MaterialTheme.typography.bodyMedium)
    }
}

@Composable private fun CardBox(title:String, description:String, content:@Composable ColumnScope.()->Unit={}) {
    Card(Modifier.fillMaxWidth(), shape=RoundedCornerShape(16.dp),colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.surface)) {
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
            Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text(description,style=MaterialTheme.typography.bodyMedium)
            content()
        }
    }
}
@Composable private fun ProjectPicker(projects:List<Project>, value:Long, set:(Long)->Unit, prefix:String="Project", unassigned:String="Unassigned") {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick={open=true}) { Text(prefix+": "+(projects.find{it.id==value}?.title ?: unassigned)) }
        DropdownMenu(open,{open=false}) {
            DropdownMenuItem(text={Text(unassigned)},onClick={set(0);open=false})
            projects.forEach { DropdownMenuItem(text={Text(it.title)},onClick={set(it.id);open=false}) }
        }
    }
}

@Composable private fun NewKey(projects:List<Project>,initial:Long,close:()->Unit,save:(String,Provider,Long,String)->Boolean) {
    var label by remember { mutableStateOf("") }; var value by remember { mutableStateOf("") }
    var project by remember { mutableLongStateOf(initial) }
    var provider by remember { mutableStateOf(Provider.GROQ) }; var list by remember { mutableStateOf(false) }
    var warning by remember { mutableStateOf("") }
    AlertDialog(onDismissRequest=close,title={Text("Add an API key")},text={
        Column(Modifier.heightIn(max=420.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("An API key lets this app connect to your provider. Save it here, then choose Check connection when you’re ready.")
            Box {
                OutlinedButton(onClick={list=true}) { Text("Provider: "+provider.title) }
                DropdownMenu(list,{list=false}) { Provider.entries.forEach { DropdownMenuItem(text={Text(it.title)},onClick={provider=it; list=false}) } }
            }
            OutlinedTextField(label,{label=it},label={Text("Key label")},singleLine=true)
            OutlinedTextField(value,{value=it},label={Text("API key")},singleLine=true,visualTransformation=PasswordVisualTransformation(),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password))
            ProjectPicker(projects,project,{project=it})
            if(warning.isNotBlank()) Text(warning,color=MaterialTheme.colorScheme.error)
        }
    },confirmButton={TextButton(onClick={
        val key=value.trim()
        warning=when {
            label.trim().length !in 1..80 -> "Enter a label, up to 80 characters."
            key.length !in 12..500 || key.any { it.code !in 33..126 } -> "Enter a complete key without spaces."
            !save(label.trim(),provider,project,key) -> "Could not protect or save this key. Nothing was stored."
            else -> ""
        }
    }) { Text("Save key") }}, dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable private fun NewProject(close:()->Unit,save:(String,String)->Boolean) {
    var name by remember { mutableStateOf("") }; var description by remember { mutableStateOf("") }; var warning by remember { mutableStateOf("") }
    AlertDialog(onDismissRequest=close,title={Text("Create a project")},text={
        Column {
            OutlinedTextField(name,{name=it},label={Text("Project name")},singleLine=true)
            OutlinedTextField(description,{description=it},label={Text("Description (optional)")},maxLines=4)
            if(warning.isNotBlank()) Text(warning,color=MaterialTheme.colorScheme.error)
        }
    },confirmButton={TextButton(onClick={
        warning=when {
            name.trim().length !in 1..80 || description.length>500 -> "Enter a name up to 80 characters and a description up to 500."
            !save(name.trim(),description.trim()) -> "Could not create this project on this device."
            else -> ""
        }
    }){Text("Create project")}},dismissButton={TextButton(onClick=close){Text("Cancel")}})
}





