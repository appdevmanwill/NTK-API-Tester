use reqwest::{blocking::Client, header::{HeaderName, HeaderValue, AUTHORIZATION}, redirect::Policy};
use std::{io::Read, time::Duration};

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
pub struct Check { pub result: &'static str, pub models: Vec<String> }
impl Check { fn status(result: &'static str) -> Self { Self { result, models:Vec::new() } } }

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
    let response = match client.get(provider.endpoint()).header(header, value).send() {
        Ok(response) => response,
        Err(err) => return Check::status(if err.is_timeout() { "Connection timed out." } else { "Could not connect to the provider." }),
    };
    match response.status().as_u16() {
        401 => return Check::status("Key rejected."),
        403 => return Check::status("Access denied. Check the key’s permissions."),
        429 => return Check::status("Rate limited. Try again after the provider resets."),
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
    parse_result(provider, &json, key)
}

fn parse_result(provider: Provider, json: &serde_json::Value, key: &str) -> Check {
    match provider {
        Provider::OpenRouter if json["data"].is_object() => Check::status("Key authenticated. Model access was not checked."),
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
                "Model metadata returned (up to 1000; first page if paginated). No generation test."
            };
            Check { result, models }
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
