use crate::config::Args;
use tauri::{WebviewUrl, WebviewWindowBuilder};

type DesktopError = Box<dyn std::error::Error + Send + Sync>;

pub fn run(args: Args) -> Result<(), DesktopError> {
    let (url, server) = tauri::async_runtime::block_on(async move {
        let listener = match crate::bind(args.port).await {
            Ok(listener) => listener,
            Err(err)
                if err.kind() == std::io::ErrorKind::AddrInUse
                    && args.database.is_none()
                    && args.config.is_none()
                    && args.import_js.is_none()
                    && !args.no_import
                    && !args.allow_registration
                    && crate::service::running(args.port).await =>
            {
                let url = url::Url::parse(&format!("http://127.0.0.1:{}/", args.port))?;
                return Ok((url, None));
            }
            Err(err) => return Err(err.into()),
        };
        let url = url::Url::parse(&format!("http://{}/", listener.local_addr()?))?;
        let app = crate::initialize(args).await?;
        let server = tokio::spawn(crate::serve(listener, app));
        Ok::<_, DesktopError>((url, Some(server)))
    })?;

    // Axum serves both the embedded frontend and API from the same origin.
    tauri::Builder::default()
        .setup(move |app| {
            let origin = url.origin();
            let downloads = origin.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Thoughts")
                .inner_size(1100.0, 760.0)
                .on_navigation(move |target| target.origin() == origin)
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .on_download(move |_, event| match event {
                    tauri::webview::DownloadEvent::Requested { url, .. } => {
                        url.origin() == downloads && url.path() == "/api/v1/open/tools/export"
                    }
                    _ => true,
                })
                .build()?;

            let Some(server) = server else { return Ok(()) };
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                match server.await {
                    Ok(Ok(())) => handle.exit(0),
                    Ok(Err(err)) => {
                        eprintln!("Thoughts server stopped: {err}");
                        handle.exit(1);
                    }
                    Err(err) => {
                        eprintln!("Thoughts server task failed: {err}");
                        handle.exit(1);
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())?;
    Ok(())
}
