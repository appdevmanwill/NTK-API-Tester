use chrono::{DateTime,Datelike,Duration,Utc};
use ntk_tester_core::quota::Metric;
use reqwest::header::HeaderMap;
use serde_json::Value;

fn number(v:&Value)->Option<f64>{ v.as_f64().filter(|x|x.is_finite() && *x>=0.0) }
fn numeric_header(headers:&HeaderMap,name:&str)->Option<f64>{
    headers.get(name)?.to_str().ok()?.parse::<f64>().ok().filter(|x|x.is_finite() && *x>=0.0)
}
fn push(out:&mut Vec<Metric>,label:&str,scope:&str,unit:&str,used:Option<f64>,limit:Option<f64>,remaining:Option<f64>,reset:Option<i64>){
    if used.is_some() || limit.is_some() || remaining.is_some() || reset.is_some(){
        out.push(Metric{label:label.into(),scope:scope.into(),unit:unit.into(),used,limit,remaining,reset_unix_ms:reset});
    }
}
pub fn now()->i64{Utc::now().timestamp_millis()}
pub fn reset_utc(interval:&str, at:i64)->Option<i64>{
    let t=DateTime::<Utc>::from_timestamp_millis(at)?;
    let date=t.date_naive(); let next=match interval{
        "daily"=>date.succ_opt()?,
        "weekly"=>date.checked_add_signed(Duration::days((7-date.weekday().num_days_from_monday()) as i64))?,
        "monthly"=>date.with_day(1)?.checked_add_months(chrono::Months::new(1))?,
        _=>return None
    };
    Some(next.and_hms_opt(0,0,0)?.and_utc().timestamp_millis())
}
fn parse_reset(v:&Value)->Option<i64>{
    DateTime::parse_from_rfc3339(v.as_str()?).ok().map(|d|d.timestamp_millis()).filter(|x|(0..=253402300799999).contains(x))
}
// Exact provider duration strings: seconds, or compound h/m/s/ms fields such as 2m59.56s.
// No guessing whether an unknown number is an epoch time; documented header names only.
fn duration_seconds(s:&str)->Option<f64>{
    if let Ok(n)=s.parse::<f64>() {return (n.is_finite() && (0.0..=31.0*86400.0).contains(&n)).then_some(n)}
    if s.is_empty(){return None} let mut total=0.0; let mut tail=s; let mut last=5;
    while !tail.is_empty(){
        let nlen=tail.find(|c:char|!c.is_ascii_digit() && c!='.')?;
        let numeric=tail[..nlen].parse::<f64>().ok()?;
        if !numeric.is_finite() || numeric<0.0{return None}
        tail=&tail[nlen..];
        let (n,rank,factor)=if tail.starts_with("ms"){(2,1,0.001)}else if tail.starts_with("s"){(1,2,1.0)}
        else if tail.starts_with("m"){(1,3,60.0)}else if tail.starts_with("h"){(1,4,3600.0)}else if tail.starts_with("d"){(1,5,86400.0)}else{return None};
        if rank>last{return None}last=rank;total+=numeric*factor;tail=&tail[n..];
    }
    (total.is_finite() && (0.0..=31.0*86400.0).contains(&total)).then_some(total)
}
fn header_reset(headers:&HeaderMap,name:&str,at:i64)->Option<i64>{
    let s=headers.get(name)?.to_str().ok()?;
    let ms=(duration_seconds(s)?*1000.0).ceil() as i64;
    at.checked_add(ms).filter(|x|(0..=253402300799999).contains(x))
}
pub fn rate_headers(provider:super::providers::Provider,headers:&HeaderMap,at:i64)->Vec<Metric>{
    use super::providers::Provider::*;
    let mut out=vec![];
    let scope="Reported response scope; not per-key history";
    let mut add=|label:&str,unit:&str,suffix:&str|{
        let limit=numeric_header(headers,&format!("x-ratelimit-limit-{suffix}"));
        let remain=numeric_header(headers,&format!("x-ratelimit-remaining-{suffix}"));
        let used=limit.zip(remain).and_then(|(l,r)|(r<=l).then_some(l-r));
        push(&mut out,label,scope,unit,used,limit,remain,header_reset(headers,&format!("x-ratelimit-reset-{suffix}"),at));
    };
    match provider{
        Groq=>{add("Requests per day","requests","requests");add("Tokens per minute","tokens","tokens");}
        SambaNova=>{add("Requests per minute","requests","requests");add("Requests per day","requests","requests-day");}
        _=>{}
    }
    out
}
pub fn retry_after(headers:&HeaderMap,at:i64)->Option<Metric>{
    let reset=header_reset(headers,"retry-after",at).or_else(||{
        DateTime::parse_from_rfc2822(headers.get("retry-after")?.to_str().ok()?).ok().map(|d|d.timestamp_millis()).filter(|x|*x>=at && *x<=at+31*86400*1000)
    })?;
    Some(Metric{label:"Retry after".into(),scope:"Response-specific rate limit".into(),unit:"time".into(),used:None,limit:None,remaining:None,reset_unix_ms:Some(reset)})
}
pub fn openrouter(data:&Value,at:i64)->Vec<Metric>{
    let mut m=vec![];
    for (field,label,period) in [("usage","All-time spend",""),("usage_daily","Daily spend","daily"),("usage_weekly","Weekly spend","weekly"),("usage_monthly","Monthly spend","monthly")]{
        let used=number(&data[field]);
        if used.is_some(){push(&mut m,label,"Key spend","USD",used,None,None,reset_utc(period,at));}
    }
    let cap=number(&data["limit"]); let remaining=number(&data["limit_remaining"]);
    let interval=data["limit_reset"].as_str().unwrap_or("");
    let interval_label=match interval{"daily"=>"daily","weekly"=>"weekly","monthly"=>"monthly",_=>"reported window"};
    let byok=match data["include_byok_in_limit"].as_bool(){Some(true)=>"; BYOK included",Some(false)=>"; BYOK excluded",None=>""};
    let scope=format!("Key cap ({interval_label}{byok})");
    if cap.is_some() || remaining.is_some(){
        let used=cap.zip(remaining).and_then(|(l,r)|(r<=l).then_some(l-r));
        push(&mut m,"Per-key credit cap",&scope,"USD",used,cap,remaining,reset_utc(interval,at));
    }
    let b=&data["effective_budget"];
    if b.is_object(){
        let scope=match b["scope"].as_str(){Some("key_limit")|Some("api_key")=>"Key budget",Some("workspace")=>"Workspace budget",Some("member")=>"Member budget",Some("workspace_default_key")=>"Workspace default key budget",Some("workspace_default_member")=>"Workspace default member budget",_=>"Enforced budget (scope unspecified)"};
        let remaining= b["remaining_usd"].as_f64().filter(|n|n.is_finite());
        push(&mut m,"Effective enforced budget",scope,"USD",number(&b["spend_usd"]),number(&b["limit_usd"]),remaining,parse_reset(&b["resets_at"]));
    }
    let free=&data["free_model_daily_requests"];
    if free.is_object(){
        let used=number(&free["used"]);let limit=number(&free["limit"]);let remaining=number(&free["remaining"]);
        if used.is_some() || limit.is_some() || remaining.is_some(){
            push(&mut m,"Free-model daily requests","Account policy; exemptions may apply","requests",used,limit,remaining,reset_utc("daily",at));
        }
    }
    m
}
pub fn balance_fields(provider:super::providers::Provider,data:&Value,at:i64)->Vec<Metric>{
    use super::providers::Provider;
    let mut out=vec![];
    match provider{
        Provider::Airforce=>{
            let amount=number(&data["balance_cents"]).or_else(||number(&data["balanceCents"]));
            // Accept only an explicit unit-bearing amount, never generic unknown balance.
            push(&mut out,"Available credit balance","Account","US cents",None,None,amount,None);
        },
        Provider::NaraRouter=>{
            let b=if data["balance"].is_object(){&data["balance"]}else{data};
            push(&mut out,"Credit total","Account reported amount","IDR",None,None,number(&b["total"]),None);
            push(&mut out,"Credit held","Account reported amount","IDR",None,None,number(&b["held"]),None);
            push(&mut out,"Credit available","Account","IDR",None,None,number(&b["available"]),None);
            let web=if data["daily_web_allowance"].is_object(){&data["daily_web_allowance"]}else{&data["web"]};
            let remain=number(&web["remaining"]).or_else(||number(&data["daily_web_remaining"])).or_else(||number(&data["web_remaining"]));
            let used=number(&web["used"]);let limit=number(&web["limit"]);
            if remain.is_some()||used.is_some()||limit.is_some(){push(&mut out,"Daily web allowance","Account web calls, not model-token quota","calls",used,limit,remain,reset_utc("daily",at));}
        },
        _=>{}
    }
    out
}
#[cfg(test)]
mod tests{
    use super::*; use reqwest::header::HeaderValue; use serde_json::json;
    #[test] fn real_fields_only_and_reset_scope(){
        let at=DateTime::parse_from_rfc3339("2026-12-23T15:00:00Z").unwrap().timestamp_millis();
        let m=openrouter(&json!({"usage":9.1,"usage_daily":0,"usage_monthly":2.0,"limit":null,"limit_remaining":null,"effective_budget":null,"free_model_daily_requests":{"limit":50,"used":23,"remaining":27}}),at);
        assert_eq!(m.len(),4);assert_eq!(m[1].used,Some(0.0));assert_eq!(m[1].limit,None);assert_eq!(m[3].remaining,Some(27.0));assert!(m[3].scope.contains("Account"));assert!(m[3].reset_unix_ms.unwrap()>at);
        let m=openrouter(&json!({"limit":12,"limit_remaining":1,"limit_reset":"weekly","effective_budget":{"scope":"workspace","limit_usd":20,"spend_usd":25,"remaining_usd":-5,"resets_at":"2026-12-28T00:00:00Z"}}),at);
        assert_eq!(m[0].used,Some(11.0));assert_eq!(m[1].remaining,Some(-5.0));assert_eq!(m[1].scope,"Workspace budget");assert_eq!(m[0].reset_unix_ms,m[1].reset_unix_ms);
        assert!(openrouter(&json!({}),at).is_empty());
    }
    #[test] fn balance_strict_units(){
        use super::super::providers::Provider;
        assert!(balance_fields(Provider::Airforce,&json!({"balance":123}),1700000000000).is_empty());
        assert_eq!(balance_fields(Provider::Airforce,&json!({"balance_cents":0}),1700000000000)[0].remaining,Some(0.0));
        let m=balance_fields(Provider::NaraRouter,&json!({"balance":{"total":100,"held":12,"available":88},"web":{"remaining":4}}),1700000000000);
        assert_eq!(m.len(),4);assert_eq!(m[2].remaining,Some(88.0));assert!(m[3].scope.contains("not model-token"));
    }
    #[test] fn documented_headers_and_retry(){
        use super::super::providers::Provider;
        let at=1700000000000;let mut h=HeaderMap::new();
        assert!(rate_headers(Provider::Groq,&h,at).is_empty());
        h.insert("x-ratelimit-limit-requests",HeaderValue::from_static("100"));
        h.insert("x-ratelimit-remaining-requests",HeaderValue::from_static("0"));
        h.insert("x-ratelimit-reset-requests",HeaderValue::from_static("2m59.56s"));
        let a=rate_headers(Provider::Groq,&h,at);assert_eq!(a[0].label,"Requests per day");assert_eq!(a[0].remaining,Some(0.0));assert_eq!(a[0].reset_unix_ms,Some(at+179560));
        let b=rate_headers(Provider::SambaNova,&h,at);assert_eq!(b[0].label,"Requests per minute");
        h.insert("retry-after",HeaderValue::from_static("2")); assert_eq!(retry_after(&h,at).unwrap().reset_unix_ms,Some(at+2000));
        assert_eq!(duration_seconds("unknown"),None);
    }
}