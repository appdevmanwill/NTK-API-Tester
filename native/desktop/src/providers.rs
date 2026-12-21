use reqwest::{blocking::Client, header::{HeaderName, HeaderValue, AUTHORIZATION}, redirect::Policy};
use std::{io::Read, time::Duration};

#[derive(Clone, Copy)]
pub enum Provider { Groq, Gemini, OpenRouter }
impl Provider {
    pub fn from_name(name: &str) -> Option<Self> {
        match name { "Groq" => Some(Self::Groq), "Google Gemini" => Some(Self::Gemini),
            "OpenRouter" => Some(Self::OpenRouter), _ => None }
    }
    pub fn name(self) -> &'static str {
        match self { Self::Groq => "Groq", Self::Gemini => "Google Gemini", Self::OpenRouter => "OpenRouter" }
    }
    fn endpoint(self) -> &'static str {
        match self {
            Self::Groq => "https://api.groq.com/openai/v1/models",
            Self::Gemini => "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
            Self::OpenRouter => "https://openrouter.ai/api/v1/key",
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
    if response.take(1_048_577).read_to_end(&mut body).is_err() || body.len() > 1_048_576 {
        return Check::status("The provider response could not be read.");
    }
    let json = match serde_json::from_slice::<serde_json::Value>(&body) {
        Ok(json) => json, Err(_) => return Check::status("The provider did not return a valid result."),
    };
    match provider {
        Provider::OpenRouter if json["data"].is_object() => Check::status("Key authenticated. Model access was not checked."),
        Provider::OpenRouter => Check::status("The provider did not confirm key access."),
        _ => {
            let (set,field) = if matches!(provider,Provider::Gemini) { ("models","name") } else { ("data","id") };
            let Some(rows) = json[set].as_array() else { return Check::status("The provider did not return a model list."); };
            let models = rows.iter().take(100).filter_map(|row| row[field].as_str())
                .filter(|id| id.len() <= 160 && !id.is_empty() && id.bytes().all(|c| c.is_ascii_graphic()))
                .map(str::to_owned).collect();
            Check { result: "Connection works. The list is provider metadata, not a generation test.", models }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unapproved_destinations_and_bad_headers() {
        assert!(Provider::from_name("https://example.invalid").is_none());
        assert!(review_key("synthetic\ninput-invalid").is_err());
        assert_eq!(review_key("  synthetic-fixture-key  ").unwrap(), "synthetic-fixture-key");
        assert_eq!(Provider::OpenRouter.endpoint(), "https://openrouter.ai/api/v1/key");
    }
}
