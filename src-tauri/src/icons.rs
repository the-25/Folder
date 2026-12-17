use dom_query::Document;
use reqwest::{Client, Url, header, redirect::Policy};
use std::{borrow::Cow, net::IpAddr, time::{Duration, Instant}, sync::{Arc, Mutex}, collections::VecDeque};
use tokio::sync::OnceCell;
use std::io::{self, Write};

const PAGE_LIMIT: usize = 1024 * 1024;

#[derive(Default)]
struct PageBytes(Vec<u8>);
impl Write for PageBytes {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let count = bytes.len().min(PAGE_LIMIT - self.0.len());
        self.0.extend_from_slice(&bytes[..count]);
        Ok(count)
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}

// Streamed pages can put the entire metadata block in the body.
#[derive(Default)]
struct PageScan {
    scanned: usize,
    head_end: Option<usize>,
    title: Option<usize>,
}
impl PageScan {
    fn ready(&mut self, data: &[u8]) -> bool {
        let start = self.scanned.saturating_sub(7);
        let find = |tag: &[u8]| data[start..].windows(tag.len())
            .position(|s| s.eq_ignore_ascii_case(tag)).map(|pos| start + pos);
        self.scanned = data.len();
        self.head_end = self.head_end.or_else(|| find(b"</head>"));
        self.title = self.title.or_else(|| find(b"</title>"));
        match (self.head_end, self.title) {
            (Some(end), Some(title)) => title < end || data.len() >= title + 8192,
            _ => false,
        }
    }
}
use tauri::ipc::Channel;
use tokio::{net::lookup_host, time::timeout};

fn public_ip(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => {
            let [a,b,_,_] = ip.octets();
            a != 0 && a < 224 && !ip.is_private() && !ip.is_loopback()
                && !ip.is_link_local() && !ip.is_documentation()
                && !(a == 100 && (64..128).contains(&b))
                && !(a == 198 && (18..20).contains(&b))
        }
        IpAddr::V6(ip) => (ip.segments()[0] & 0xe000) == 0x2000 && ip.segments()[0] != 0x2002,
    }
}

// Reuse DNS and TLS only for the exact HTTPS host pinned to verified public addresses.
static CLIENTS: Mutex<VecDeque<(String, Instant, Client)>> = Mutex::new(VecDeque::new());

async fn client_for(host: &str) -> Option<Client> {
    {
        let mut clients = CLIENTS.lock().ok()?;
        clients.retain(|(_, since, _)| since.elapsed() < Duration::from_secs(60));
        if let Some((_, _, client)) = clients.iter().find(|(name, _, _)| name == host) {
            return Some(client.clone());
        }
    }
    let addresses: Vec<_> = lookup_host((host,443)).await.ok()?
        .filter(|addr| public_ip(addr.ip())).collect();
    if addresses.is_empty() { return None; }
    let client = Client::builder().redirect(Policy::none()).no_proxy()
        .resolve_to_addrs(host,&addresses)
        .timeout(Duration::from_secs(6))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Folder/0.1")
        .build().ok()?;
    let mut clients = CLIENTS.lock().ok()?;
    if clients.len() >= 32 { clients.pop_front(); }
    clients.push_back((host.to_owned(),Instant::now(),client.clone()));
    Some(client)
}

async fn fetch(mut url: Url, page: bool, limit: usize) -> Option<(Url, Vec<u8>, Option<String>)> {
    for _ in 0..4 {
        if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() || url.password().is_some() {
            return None;
        }
        let host = url.domain()?;
        if !host.contains('.') || host.ends_with(".local") { return None; }
        let client = client_for(host).await?;
        let mut request = client.get(url.clone());
        if page { request = request.header(header::ACCEPT_ENCODING, "gzip"); }
        let mut response = request.send().await.ok()?;
        if response.status().is_redirection() {
            let next = url.join(response.headers().get(header::LOCATION)?.to_str().ok()?).ok()?;
            if page && next.domain()?.trim_start_matches("www.") != host.trim_start_matches("www.") {
                return None;
            }
            url = next;
            continue;
        }
        if !response.status().is_success() { return None; }
        let content_type = response.headers().get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok()).map(str::to_owned);
        let gzip = page && response.headers().get(header::CONTENT_ENCODING)
            .is_some_and(|v| v == "gzip");
        let mut decoder = flate2::write::GzDecoder::new(PageBytes::default());
        let mut scan = PageScan::default();
        let mut data = Vec::new();
        let mut received = 0;
        while let Some(chunk) = response.chunk().await.ok()? {
            if gzip {
                received += chunk.len();
                if received > limit { break; }
                let result = decoder.write_all(&chunk);
                let bytes = &decoder.get_ref().0;
                if bytes.len() == limit || scan.ready(bytes) { break; }
                result.ok()?;
                continue;
            }
            if data.len() + chunk.len() > limit {
                if !page { return None; }
                data.extend_from_slice(&chunk[..limit - data.len()]);
                break;
            }
            data.extend_from_slice(&chunk);
            if page && scan.ready(&data) { break; }
        }
        if gzip { data = std::mem::take(&mut decoder.get_mut().0); }
        return Some((url,data,content_type));
    }
    None
}

fn candidates(root: &Url, html: &str) -> Vec<Url> {
    let doc = Document::from(html);
    let mut links = Vec::new();
    for node in doc.select("link[rel][href]").nodes() {
        let Some(rel) = node.attr("rel") else { continue };
        if !rel.split_whitespace().any(|token| matches!(token.to_ascii_lowercase().as_str(), "icon" | "apple-touch-icon" | "apple-touch-icon-precomposed")) {
            continue;
        }
        let Some(href) = node.attr("href") else { continue };
        let Ok(url) = root.join(&href) else { continue };
        let size = node.attr("sizes").and_then(|s| s.split('x').next()?.parse::<u32>().ok()).unwrap_or(32);
        let rank = if url.path().ends_with(".svg") { 256 } else { size.min(192) };
        links.push((rank,url));
    }
    links.sort_by_key(|(size,_)| std::cmp::Reverse(*size));
    let mut result = Vec::new();
    for (_,url) in links {
        if !result.contains(&url) { result.push(url); }
        if result.len() == 3 { break; }
    }
    if let Ok(default) = root.join("/favicon.ico") {
        if !result.contains(&default) { result.push(default); }
    }
    result
}

type Metadata = (String, String, String);
struct Head {
    fields: Metadata,
    image: Option<Url>,
    icons: Vec<Url>,
}

// Share in-flight HTML and keep only parsed fields. Failed requests leave the cell empty.
type Entry = (String, Instant, Arc<OnceCell<Arc<Head>>>);
static HEADS: Mutex<VecDeque<Entry>> = Mutex::new(VecDeque::new());

async fn site_head(host: &str) -> Option<Arc<Head>> {
    let cell = {
        let mut heads = HEADS.lock().ok()?;
        heads.retain(|(_, saved, _)| saved.elapsed() < Duration::from_secs(120));
        if let Some((_, _, cell)) = heads.iter().find(|(name, _, _)| name == host) {
            cell.clone()
        } else {
            if heads.len() >= 32 { heads.pop_front(); }
            let cell = Arc::new(OnceCell::new());
            heads.push_back((host.to_owned(), Instant::now(), cell.clone()));
            cell
        }
    };
    cell.get_or_try_init(|| async {
        let root = Url::parse(&format!("https://{host}/")).map_err(|_| ())?;
        if root.domain() != Some(host) { return Err(()); }
        let (base, bytes, content_type) = fetch(root,true,PAGE_LIMIT).await.ok_or(())?;
        let html = decode_html(&bytes, content_type.as_deref(), host);
        let (title,description,color,image) = metadata(&base,&html);
        Ok(Arc::new(Head {
            fields: (title, description, color), image, icons: candidates(&base,&html),
        }))
    }).await.ok().cloned()
}

async fn discover(host: &str, on_metadata: Channel<Metadata>) -> Option<Vec<u8>> {
    let root = Url::parse(&format!("https://{host}/")).ok()?;
    if root.domain()? != host { return None; }
    let icons = match site_head(host).await {
        Some(head) => {
            let _ = on_metadata.send(head.fields.clone());
            head.icons.clone()
        }
        None => candidates(&root, ""),
    };
    for url in icons {
        let Some((_,icon,_)) = fetch(url,false,512 * 1024).await else { continue };
        if icon.starts_with(b"\x89PNG") || icon.starts_with(b"\0\0\x01\0") ||
            icon.starts_with(b"\xff\xd8") || icon.starts_with(b"GIF8") ||
            icon.get(8..12) == Some(b"WEBP") ||
            String::from_utf8_lossy(&icon[..icon.len().min(1024)]).contains("<svg") {
            return Some(icon);
        }
    }
    None
}

#[tauri::command]
pub async fn site_icon(host: String, on_metadata: Channel<Metadata>) -> Result<tauri::ipc::Response, ()> {
    let bytes = timeout(Duration::from_secs(16),discover(&host,on_metadata)).await.ok().flatten().ok_or(())?;
    Ok(tauri::ipc::Response::new(bytes))
}


fn charset(content_type: &str) -> Option<&str> {
    content_type.split(';').skip(1).find_map(|parameter| {
        let (name, value) = parameter.split_once('=')?;
        name.trim().eq_ignore_ascii_case("charset")
            .then_some(value.trim().trim_matches(['\'', '"']))
    })
}

fn decode_html<'a>(html: &'a [u8], content_type: Option<&str>, host: &str) -> Cow<'a, str> {
    if let Some(utf8) = html.strip_prefix(b"\xef\xbb\xbf") {
        return String::from_utf8_lossy(utf8);
    }
    let header_charset = content_type.and_then(charset);
    let utf8 = std::str::from_utf8(html);
    let meta_charset = if header_charset.is_none() && utf8.is_err() {
        let head = String::from_utf8_lossy(&html[..html.len().min(4096)]);
        let doc = Document::from(head.as_ref());
        doc.select("meta[charset]").attr("charset").map(|value| value.to_string())
            .or_else(|| doc.select("meta[http-equiv='content-type' i]").attr("content")
                .and_then(|value| charset(&value).map(str::to_owned)))
    } else {
        None
    };
    let legacy_cyrillic = match header_charset.or(meta_charset.as_deref()) {
        Some(label) => matches!(label.trim().to_ascii_lowercase().as_str(), "windows-1251" | "cp1251" | "x-cp1251"),
        None => utf8.is_err() && matches!(host.trim_start_matches("www."), "vk.com" | "vk.ru"),
    };
    if !legacy_cyrillic { return String::from_utf8_lossy(html); }

    // Windows-1251 uses ASCII and two consecutive Cyrillic alphabets around this table.
    let extended: Vec<_> = "ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u{98}™љ›њќћџ\u{a0}ЎўЈ¤Ґ¦§Ё©Є«¬\u{ad}®Ї°±Ііґµ¶·ё№є»јЅѕї".chars().collect();
    Cow::Owned(html.iter().map(|&byte| match byte {
        0..=127 => char::from(byte),
        128..=191 => extended[usize::from(byte - 128)],
        _ => char::from_u32(u32::from(byte) - 192 + 0x410).unwrap(),
    }).collect())
}

fn metadata(base: &Url, html: &str) -> (String, String, String, Option<Url>) {
    let doc = Document::from(html);
    let field = |selector: &str| doc.select(selector).attr("content").map(|s| s.to_string()).unwrap_or_default();
    let mut title = field("meta[property='og:title']");
    if title.is_empty() { title = doc.select("title").text().to_string(); }
    let mut description = field("meta[property='og:description']");
    if description.is_empty() { description = field("meta[name='description']"); }
    let color = field("meta[name='theme-color']");
    let image = ["meta[property='og:image']", "meta[name='twitter:image']"].iter()
        .map(|s| field(s)).find(|s| !s.trim().is_empty())
        .and_then(|s| base.join(s.trim()).ok());
    (title.trim().chars().take(150).collect(), description.trim().chars().take(360).collect(),
        color.trim().chars().take(10).collect(), image)
}

async fn preview_image(url: Url) -> Option<String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let (_,data,_) = fetch(url,false,3*1024*1024).await?;
    let kind = if data.starts_with(b"\x89PNG") { "png" }
        else if data.starts_with(b"\xff\xd8") { "jpeg" }
        else if data.starts_with(b"RIFF") && data.get(8..12)==Some(b"WEBP") { "webp" }
        else { return None };
    Some(format!("data:image/{kind};base64,{}", STANDARD.encode(data)))
}

#[tauri::command]
pub async fn site_preview(
    host: String,
    on_metadata: Channel<(String, String, String)>,
) -> Result<(String, String, String, Option<String>, bool), ()> {
    let head = timeout(Duration::from_secs(8),site_head(&host)).await
        .map_err(|_| ())?.ok_or(())?;
    let (title,description,color) = head.fields.clone();
    let image = head.image.clone();
    let has_image = image.is_some();
    let art = match image {
        Some(url) => {
            let _ = on_metadata.send((title.clone(), description.clone(), color.clone()));
            timeout(Duration::from_secs(4),preview_image(url)).await.ok().flatten()
        }
        None => None,
    };
    Ok((title,description,color,art,has_image))
}

#[test]
fn streamed_metadata() {
    let mut scan = PageScan::default();
    let mut html = String::from("<head></head><body>");
    html.push_str(&" ".repeat(550_000));
    html.push_str("<div hidden><title>Late title</tit");
    assert!(!scan.ready(html.as_bytes()));
    html.push_str("le><meta property='og:image' content='/art.png'></div>");
    html.push_str(&" ".repeat(8192));
    assert!(scan.ready(html.as_bytes()));
    let root = Url::parse("https://example.org/").unwrap();
    let (title, _, _, image) = metadata(&root, &html);
    assert_eq!(title, "Late title");
    assert_eq!(image.unwrap().path(), "/art.png");
    assert!(PageScan::default().ready(b"<head><title>Early</title></head>"));
}

#[test]
fn preview_fields() {
    let root = Url::parse("https://example.org/").unwrap();
    let (title,description,color,url) = metadata(&root,r#"<title>Folder &amp; Co</title><meta name="description" content="Test"><meta property="og:image" content="/card.jpg">"#);
    assert_eq!((title.as_str(),description.as_str(),color.as_str()),("Folder & Co","Test",""));
    assert_eq!(url.unwrap().as_str(),"https://example.org/card.jpg");
}

#[test]
fn windows_1251_metadata() {
    let root = Url::parse("https://vk.ru/").unwrap();
    let title = b"<title>\xc2\xca\xee\xed\xf2\xe0\xea\xf2\xe5</title>";
    for (page, content_type, domain) in [
        (title.to_vec(), Some("text/html; Charset=\"WINDOWS-1251\""), "example.org"),
        ([b"<meta charset='windows-1251'>".as_slice(), title].concat(), None, "example.org"),
        ([b"<meta http-equiv='Content-Type' content='text/html; charset=windows-1251'>".as_slice(), title].concat(), None, "example.org"),
        (title.to_vec(), None, "vk.ru"),
    ] {
        let html = decode_html(&page, content_type, domain);
        assert_eq!(metadata(&root, &html).0, "ВКонтакте");
    }
}
