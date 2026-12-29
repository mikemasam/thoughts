use axum::{
    body::Body,
    http::{Method, Uri, header},
    response::{IntoResponse, Response},
};
use rust_embed::RustEmbed;

#[derive(RustEmbed)]
#[folder = "../web/dist/"]
struct Web;

pub async fn serve(method: Method, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    if path.starts_with("api/") || !matches!(method, Method::GET | Method::HEAD) {
        return crate::error(404, "Route not found").into_response();
    }
    let file = if path.is_empty() { "index.html" } else { path };
    let Some(asset) = Web::get(file) else {
        return axum::http::StatusCode::NOT_FOUND.into_response();
    };
    let mime = mime_guess::from_path(file).first_or_octet_stream();
    let cache = if file.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    (
        [
            (header::CONTENT_TYPE, mime.as_ref()),
            (header::CACHE_CONTROL, cache),
        ],
        Body::from(asset.data.into_owned()),
    )
        .into_response()
}
