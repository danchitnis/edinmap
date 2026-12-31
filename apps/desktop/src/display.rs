use winit::window::Window;

// Report the last configured frame. A capable screen can temporarily have
// no extra brightness available, even while using the floating-point layer.
pub fn status(hdr: bool, extended: bool, headroom: f32) -> String {
    if extended && headroom > 1. {
        format!("HDR ON · Metal EDR {headroom:.2}×")
    } else if extended {
        "HDR OFF · No headroom".into()
    } else if hdr {
        "HDR OFF · Tone-mapped SDR".into()
    } else {
        "HDR OFF · SDR".into()
    }
}

#[cfg(target_os = "macos")]
pub fn headroom(window: &Window, enable: bool) -> f32 {
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    extern "C" {
        fn edinmap_display(view: *mut std::ffi::c_void, enable: bool) -> f32;
    }
    if let Ok(handle) = window.window_handle() {
        if let RawWindowHandle::AppKit(h) = handle.as_raw() {
            // Called on the window thread while the borrowed view is alive.
            return unsafe { edinmap_display(h.ns_view.as_ptr(), enable) };
        }
    }
    0.
}

#[cfg(not(target_os = "macos"))]
pub fn headroom(_: &Window, _: bool) -> f32 {
    0.
}

#[cfg(test)]
mod tests {
    #[test]
    fn status_tracks_output_and_available_brightness() {
        use super::status;
        assert_eq!(status(false, false, 2.), "HDR OFF · SDR");
        assert_eq!(status(true, false, 2.), "HDR OFF · Tone-mapped SDR");
        assert_eq!(status(true, true, 1.), "HDR OFF · No headroom");
        assert_eq!(status(true, true, 1.25), "HDR ON · Metal EDR 1.25×");
    }
}
