// Compiles the C++ tracker with the system compiler (no crates needed) and links it into the shim.
use std::path::PathBuf;
use std::process::Command;

fn main() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("..");
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let cxx = std::env::var("CXX").unwrap_or_else(|_| "c++".into());
    let mut objs = Vec::new();
    for f in ["src/tracker.cpp", "src/tracker_capi.cpp"] {
        let src = root.join(f);
        println!("cargo:rerun-if-changed={}", src.display());
        let obj = out.join(PathBuf::from(f).file_name().unwrap()).with_extension("o");
        let ok = Command::new(&cxx)
            .args(["-std=c++20", "-O2", "-fPIC", "-Wall", "-c"])
            .arg("-I")
            .arg(root.join("include"))
            .arg(&src)
            .arg("-o")
            .arg(&obj)
            .status()
            .expect("c++ compiler");
        assert!(ok.success(), "compiling {f}");
        objs.push(obj);
    }
    println!("cargo:rerun-if-changed={}", root.join("include/readers/tracker.h").display());
    let lib = out.join("libtracker_cpp.a");
    let _ = std::fs::remove_file(&lib);
    let ok = Command::new("ar").arg("crs").arg(&lib).args(&objs).status().expect("ar");
    assert!(ok.success());
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=tracker_cpp");
    let stdlib = if cfg!(target_os = "macos") { "c++" } else { "stdc++" };
    println!("cargo:rustc-link-lib=dylib={stdlib}");
}
