use reqwest::{blocking::Client, header::{HeaderName, HeaderValue, AUTHORIZATION}, redirect::Policy};
use std::{io::Read, time::Duration};
use ntk_tester_core::quota::Metric;
use crate::quota;

#[derive(Clone, Copy)]
pub enum Provider { Groq, Gemini, OpenRouter, Airforce, Cohere, NaraRouter, SambaNova }
impl Provider {
    pub fn from_name(name: &str) -> Option<Self> {
        match name { "groq"|"Groq" => Some(Self::Groq), "gemini"|"Google Gemini" => Some(Self::Gemini),
            "openrouter"|"OpenRouter" => Some(Self::OpenRouter), "airforce"|"Airforce" => Some(Self::Airforce), "cohere"|"Cohere" => Some(Self::Cohere), "nararouter"|"NaraRouter" => Some(Self::NaraRouter), "sambanova"|"SambaNova" => Some(Self::SambaNova), _ => None }
    }
    pub fn name(self) -> &'static str {
        match self { Self::Groq => "Groq", Self::Gemini => "Google Gemini", Self::OpenRouter => "OpenRouter", Self::Airforce => "Airforce", Self::Cohere => "Cohere", Self::NaraRouter => "NaraRouter", Self::SambaNova => "SambaNova" }
    }
    pub fn dashboard(self)->&'static str {
        match self {
            Self::Groq=>"https://console.groq.com/",
            Self::Gemini=>"https://aistudio.google.com/",
            Self::OpenRouter=>"https://openrouter.ai/activity",
            Self::Airforce=>"https://api.airforce/",
            Self::Cohere=>"https://dashboard.cohere.com/",
            Self::NaraRouter=>"https://router.bynara.id/",
            Self::SambaNova=>"https://cloud.sambanova.ai/",
        }
    }
    pub fn capability(self)->&'static str {
        match self {
            Self::OpenRouter=>"Key spend, key cap, effective budget and account free-model requests when returned. Not account balance.",
            Self::Groq=>"Request/day and token/minute response headers when returned. Limits vary by project/model.",
            Self::SambaNova=>"Response request/minute and request/day headers when returned. Limits vary by model/tier.",
            Self::Gemini=>"Project/model/tier limits are not reported by this key's model-list endpoint. See AI Studio.",
            Self::Cohere=>"Key type and model quota are not reliably reported by the list endpoint. See provider dashboard.",
            Self::Airforce=>"Catalog may be public. Balance cannot be verified by the catalog; see provider dashboard.",
            Self::NaraRouter=>"Model metadata only; separate account balance and web allowance are not model-token quotas. See provider dashboard.",
        }
    }
    fn endpoint(self) -> &'static str {
        match self {
            Self::Groq => "https://api.groq.com/openai/v1/models",
            Self::Gemini => "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
            Self::OpenRouter => "https://openrouter.ai/api/v1/key",
            Self::Airforce => "https://api.airforce/v1/models",
            Self::Cohere => "https://api.cohere.com/v1/models?page_size=100",
            Self::NaraRouter => "https://router.bynara.id/v1/models",
            Self::SambaNova => "https://api.sambanova.ai/v1/models",
        }
    }
}
pub struct Check { pub result: &'static str, pub models: Vec<String>, pub metrics:Vec<Metric>, pub source:&'static str, pub note:&'static str }
impl Check { pub fn status(result: &'static str) -> Self { Self { result, models:Vec::new(), metrics:vec![], source:"Connection check", note:"No quota data returned. A failed check is not proof that the allowance is depleted." } } }

pub fn review_key(key: &str) -> Result<&str, &'static str> {
    let key = key.trim();
    if key.len() < 12 || key.len() > 500 || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("Enter one complete provider key without spaces.");
    }
    Ok(key)
}

// Never send generation requests, follow redirects, or log provider replies.
pub fn check(provider: Provider, key: &str) -> Check {
    let key = match review_key(key) { Ok(key) => key, Err(reason) => return Check::status(reason) };
    let client = match Client::builder().https_only(true).no_proxy().redirect(Policy::none())
        .timeout(Duration::from_secs(12)).connect_timeout(Duration::from_secs(5)).build() {
        Ok(client) => client, Err(_) => return Check::status("Could not start the secure connection."),
    };
    let (header, value) = if matches!(provider, Provider::Gemini) {
        (HeaderName::from_static("x-goog-api-key"), HeaderValue::from_str(key))
    } else {
        (AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {key}")))
    };
    let mut value = match value { Ok(value)=>value, Err(_)=>return Check::status("Invalid key format.") };
    value.set_sensitive(true);
    let response = match client.get(provider.endpoint()).header(header, value.clone()).send() {
        Ok(response) => response,
        Err(err) => return Check::status(if err.is_timeout() { "Connection timed out." } else { "Could not connect to the provider." }),
    };
    let at=quota::now();
    let mut metrics=quota::rate_headers(provider,response.headers(),at);
    let status=response.status().as_u16();
    if status==429 { if let Some(retry)=quota::retry_after(response.headers(),at){metrics.push(retry);} }
    match status {
        401 => return Check::status("Key rejected."),
        403 => return Check::status("Access denied. Check the key’s permissions."),
        429 => { let mut result=Check::status("Rate limited (HTTP 429)."); result.metrics=metrics; result.source="Provider response headers"; result.note=provider.capability(); return result; },
        200..=299 => (),
        _ => return Check::status("The provider returned an unexpected response."),
    }
    let mut body = Vec::new();
    if response.take(4_194_305).read_to_end(&mut body).is_err() || body.len() > 4_194_304 {
        return Check::status("The provider response could not be read.");
    }
    let json = match serde_json::from_slice::<serde_json::Value>(&body) {
        Ok(json) => json, Err(_) => return Check::status("The provider did not return a valid result."),
    };
    let mut result=parse_result(provider, &json, key);
    if matches!(provider,Provider::OpenRouter) && json["data"].is_object() {
        result.metrics=quota::openrouter(&json["data"],at);
        result.source="OpenRouter GET /api/v1/key";
        if let Some(expiry)=expiry_status(&json["data"],at){result.result=expiry;}
    } else if matches!(provider,Provider::Groq|Provider::SambaNova) {
        result.metrics=metrics;
        result.source="Provider model-list HTTP response headers";
    }
    result.note=if matches!(provider,Provider::OpenRouter) && json["data"].get("limit").is_some_and(serde_json::Value::is_null){
        "No configured per-key cap was reported (null). This is not unlimited account credit. Free-model daily allowance is account policy; exemptions may apply."
    }else{provider.capability()};
    if matches!(provider,Provider::Airforce|Provider::NaraRouter) && !result.models.is_empty() {
        let (metrics,note)=balance_read(provider,&client,value,at);
        result.note=note;
        if !metrics.is_empty(){
            result.metrics=metrics;result.source="Provider MCP get_balance (free read)";
            if matches!(provider,Provider::Airforce){result.result="Balance metadata accepted. No generation test.";}
        }
    }
    result
}

// Fixed, documented free-read MCP method only. No tool discovery execution, generation,
// server-suggested destinations, or arbitrary methods. Abort a denied handshake.
pub fn expiry_status(data:&serde_json::Value,at:i64)->Option<&'static str>{
    let expiry=chrono::DateTime::parse_from_rfc3339(data["expires_at"].as_str()?).ok()?.timestamp_millis();
    if expiry<=at{Some("Provider reports key expiry passed.")}
    else if expiry-at<=86_400_000{Some("Key authenticated; expiry within 24h.")}
    else{None}
}
fn balance_read(provider:Provider,client:&Client,auth:HeaderValue,at:i64)->(Vec<Metric>,&'static str){
    use serde_json::{Value,json};
    let url=match provider{Provider::Airforce=>"https://api.airforce/mcp",Provider::NaraRouter=>"https://router.bynara.id/mcp",_=>return(vec![],"Balance endpoint unavailable.")};
    let init=json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"NTK API Tester","version":"0.3.0"}}});
    let mut session:Option<HeaderValue>=None;
    let request=|body:&Value,session:&Option<HeaderValue>|{
        let mut r=client.post(url).header(AUTHORIZATION,auth.clone()).header("Accept","application/json").header("Content-Type","application/json").header("MCP-Protocol-Version","2025-06-18");
        if let Some(s)=session{r=r.header("Mcp-Session-Id",s.clone());}
        r.body(body.to_string()).send()
    };
    let read=|response:reqwest::blocking::Response|->Option<Value>{
        let mut bytes=vec![];
        if response.take(262145).read_to_end(&mut bytes).is_err() || bytes.len()>262144{return None}
        serde_json::from_slice(&bytes).ok()
    };
    let Ok(reply)=request(&init,&None) else{return(vec![],"Balance unavailable: could not connect to provider MCP.")};
    if !reply.status().is_success(){return(vec![],"Balance unavailable: provider denied or rejected MCP setup. See dashboard.")}
    if let Some(h)=reply.headers().get("Mcp-Session-Id"){
        if h.as_bytes().len()>256{return(vec![],"Balance unavailable: invalid MCP session.")}
        let mut h=h.clone();h.set_sensitive(true);session=Some(h);
    }
    let Some(value)=read(reply) else{return(vec![],"Balance unavailable: unrecognized MCP initialization response.")};
    if value["id"].as_i64()!=Some(1) || value["result"]["protocolVersion"].as_str()!=Some("2025-06-18"){return(vec![],"Balance unavailable: unsupported MCP protocol.")}
    let notification=json!({"jsonrpc":"2.0","method":"notifications/initialized"});
    let Ok(reply)=request(&notification,&session) else{return(vec![],"Balance unavailable: MCP initialization was not confirmed.")};
    if !reply.status().is_success(){return(vec![],"Balance unavailable: provider declined MCP setup.")}
    drop(reply);
    let call=json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_balance","arguments":{}}});
    let Ok(reply)=request(&call,&session) else{return(vec![],"Balance unavailable: provider balance request failed.")};
    if !reply.status().is_success(){return(vec![],"Balance unavailable: provider denied balance permission. See dashboard.")}
    let Some(value)=read(reply) else{return(vec![],"Balance unavailable: unrecognized response.")};
    if value["id"].as_i64()!=Some(2) || value.get("error").is_some() || value["result"]["isError"].as_bool()==Some(true){return(vec![],"Balance unavailable: provider rejected the balance read.")}
    let result=&value["result"];
    let payload=if result["structuredContent"].is_object(){Some(result["structuredContent"].clone())}else{
        result["content"].as_array().and_then(|items|items.iter().filter(|x|x["type"].as_str()==Some("text")).find_map(|x|serde_json::from_str::<Value>(x["text"].as_str()?).ok()))
    };
    let Some(payload)=payload else{return(vec![],"Balance unavailable: provider response shape unverified.")};
    let metrics=quota::balance_fields(provider,&payload,at);
    if metrics.is_empty(){return(metrics,"Balance unavailable: provider did not return recognized numeric fields. See dashboard.")}
    (metrics,if matches!(provider,Provider::Airforce){"Account credit balance in US cents; not a per-key model quota."}else{"Account balance in IDR; web allowance is not a model-token quota."})
}
fn parse_result(provider: Provider, json: &serde_json::Value, key: &str) -> Check {
    match provider {
        Provider::OpenRouter if json["data"].is_object() => Check::status("Key authenticated. No generation attempted."),
        Provider::OpenRouter => Check::status("The provider did not confirm key access."),
        _ => {
            let (set,field) = if matches!(provider,Provider::Gemini|Provider::Cohere) { ("models","name") } else { ("data","id") };
            let Some(rows) = json[set].as_array() else { return Check::status("The provider did not return a model list."); };
            let mut seen = std::collections::HashSet::new();
            let models = rows.iter().filter_map(|row| row[field].as_str())
                .filter(|id| id.len() <= 160 && !id.is_empty() && !id.contains(key) && id.bytes().all(|c| c.is_ascii_graphic()))
                .filter(|id| seen.insert(*id)).take(1000).map(str::to_owned).collect();
            let result = if matches!(provider, Provider::Airforce) {
                "Catalog returned. Public models may be listed even without valid authentication."
            } else {
                "Model metadata accepted. No generation test."
            };
            Check { result, models,metrics:vec![],source:"Provider model-list response",note:provider.capability() }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_provider_mappings_and_response_shapes() {
        use serde_json::json;
        let cases = [
            ("Groq", "https://api.groq.com/openai/v1/models", json!({"data":[{"id":"one"}]})),
            ("Google Gemini", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", json!({"models":[{"name":"one"}]})),
            ("Airforce", "https://api.airforce/v1/models", json!({"data":[{"id":"one"}]})),
            ("Cohere", "https://api.cohere.com/v1/models?page_size=100", json!({"models":[{"name":"one"}]})),
            ("NaraRouter", "https://router.bynara.id/v1/models", json!({"data":[{"id":"one"}]})),
            ("SambaNova", "https://api.sambanova.ai/v1/models", json!({"data":[{"id":"one"}]})),
        ];
        for (name, endpoint, fixture) in cases {
            let p = Provider::from_name(name).unwrap();
            assert_eq!(p.name(), name);
            assert_eq!(p.endpoint(), endpoint);
            assert_eq!(parse_result(p, &fixture, "fixture-key-only").models, ["one"]);
            assert!(parse_result(p, &json!({"error":"fixture"}), "fixture-key-only").models.is_empty());
        }
        assert!(parse_result(Provider::Airforce, &json!({"data":[]}), "fixture-key-only").result.contains("even without"));
        assert!(parse_result(Provider::OpenRouter, &json!({"data":{}}), "fixture-key-only").result.contains("authenticated"));
        let catalog = json!({"data": (0..663).map(|n| json!({"id":format!("fixture-{n}")})).collect::<Vec<_>>()});
        assert_eq!(parse_result(Provider::Airforce, &catalog, "fixture-key-only").models.len(), 663);
        let echo = json!({"data":[{"id":"model-fixture-key-only"},{"id":"safe"},{"id":"safe"}]});
        assert_eq!(parse_result(Provider::Airforce, &echo, "fixture-key-only").models, ["safe"]);
    }
    #[test]
    fn rejects_unapproved_destinations_and_bad_headers() {
        assert!(Provider::from_name("https://example.invalid").is_none());
        assert!(review_key("synthetic\ninput-invalid").is_err());
        assert_eq!(review_key("  synthetic-fixture-key  ").unwrap(), "synthetic-fixture-key");
        assert_eq!(Provider::OpenRouter.endpoint(), "https://openrouter.ai/api/v1/key");
    }
}
