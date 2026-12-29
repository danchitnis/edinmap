fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    for (source, object) in [
        ("../../modes/cycling/macos/bluetooth.m", "cycling.o"),
        ("../../controllers/gamepad.m", "gamepad.o"),
    ] {
        println!("cargo:rerun-if-changed={source}");
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join(object);
        let status = std::process::Command::new("xcrun")
            .args(["clang", "-fobjc-arc", "-fblocks", "-c", source, "-o"])
            .arg(&out)
            .status()
            .expect("Apple clang");
        assert!(status.success());
        println!("cargo:rustc-link-arg={}", out.display());
    }
    println!("cargo:rustc-link-lib=framework=GameController");
    println!("cargo:rustc-link-lib=framework=CoreBluetooth");
    println!("cargo:rustc-link-lib=framework=Foundation");
}
