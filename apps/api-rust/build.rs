fn main() {
    #[cfg(feature = "web")]
    println!("cargo:rerun-if-changed=../web/dist");
    #[cfg(feature = "desktop")]
    tauri_build::build();
}
