#import <AppKit/AppKit.h>
#import <QuartzCore/CAMetalLayer.h>

// wgpu may own the backing layer or attach a Metal sublayer to the view.
// Query the window's screen, since a Mac can have both SDR and XDR displays.
float edinmap_display(void *ptr, bool enable) {
    NSView *view = (__bridge NSView *)ptr;
    CALayer *layer = view.layer;
    if (![layer isKindOfClass:CAMetalLayer.class]) {
        layer = nil;
        for (CALayer *child in view.layer.sublayers) {
            if ([child isKindOfClass:CAMetalLayer.class]) { layer = child; break; }
        }
    }
    CAMetalLayer *metal = (CAMetalLayer *)layer;
    if (!metal) return 0;
    NSScreen *screen = view.window.screen;
    bool extended = enable && screen.maximumPotentialExtendedDynamicRangeColorComponentValue > 1;
    // egui outputs sRGB transfer values, including on floating-point targets.
    CGColorSpaceRef space = extended ? NSColorSpace.extendedSRGBColorSpace.CGColorSpace : NULL;
    if (metal.colorspace != space) metal.colorspace = space;
    return extended && space ? MAX(1., screen.maximumExtendedDynamicRangeColorComponentValue) : 0;
}
