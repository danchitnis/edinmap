#import <GameController/GameController.h>
#import <CoreHaptics/CoreHaptics.h>
#import <stdatomic.h>

// Only the main thread selects a device. The serial queue owns the engine
// and player so starting the controller cannot stall a rendered frame.
static __weak GCController *selected;
static atomic_uint generation;
static dispatch_queue_t feedbackQueue(void) {
    static dispatch_queue_t queue;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        queue = dispatch_queue_create("org.edinmap.controller", DISPATCH_QUEUE_SERIAL);
    });
    return queue;
}

static GCController *activeController(void) {
    GCController *controller = GCController.current;
    if (controller.extendedGamepad) return controller;
    for (GCController *candidate in GCController.controllers) {
        if (candidate.extendedGamepad) return candidate;
    }
    return nil;
}

bool edinmap_has_rumble(void) {
    if (@available(macOS 11.0, *)) return activeController().haptics != nil;
    return false;
}

// Keep the limit in the event itself. A dead process cannot service a timer,
// and some controllers accept parameter changes without applying them.
static const float maxDuration = 0.20f;

API_AVAILABLE(macos(11.0))
@interface EdinmapGrip : NSObject {
    CHHapticEngine *_engine;
    id<CHHapticPatternPlayer> _player;
}
- (instancetype)initWithDevice:(GCDeviceHaptics *)device locality:(GCHapticsLocality)locality;
- (BOOL)play:(float)level seconds:(float)seconds token:(unsigned)token error:(NSError **)error;
- (void)stop;
- (void)shutdown:(dispatch_group_t)group;
@end

static CHHapticEvent *gripEvent(float level, float seconds) {
    NSArray *parameters = @[
        [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity
            value:level],
        [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness
            value:0.4f]
    ];
    return [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous
        parameters:parameters relativeTime:0 duration:seconds];
}

@implementation EdinmapGrip
- (instancetype)initWithDevice:(GCDeviceHaptics *)device locality:(GCHapticsLocality)locality {
    self = [super init];
    if (self) {
        _engine = [device createEngineWithLocality:locality];
        if (!_engine) return nil;
        _engine.playsHapticsOnly = YES;
        _engine.autoShutdownEnabled = YES;
    }
    return self;
}
- (void)stop {
    [_player stopAtTime:CHHapticTimeImmediate error:nil];
    _player = nil;
}
- (void)shutdown:(dispatch_group_t)group {
    [self stop];
    if (!_engine) return;
    if (group) dispatch_group_enter(group);
    [_engine stopWithCompletionHandler:^(NSError *error) {
        if (error) NSLog(@"Controller engine stop failed: %@", error);
        if (group) dispatch_group_leave(group);
    }];
    _engine = nil;
}
- (BOOL)play:(float)level seconds:(float)seconds token:(unsigned)token error:(NSError **)error {
    if (level <= 0) {
        [self stop];
        return YES;
    }
    if (![_engine startAndReturnError:error]) return NO;
    CHHapticEvent *event = gripEvent(level, seconds);
    CHHapticPattern *pattern = [[CHHapticPattern alloc] initWithEvents:@[event] parameters:@[] error:error];
    if (!pattern) return NO;
    id<CHHapticPatternPlayer> next = [_engine createPlayerWithPattern:pattern error:error];
    if (!next) return NO;
    // Never sum two events on one motor. Discard a slow startup cancelled by
    // a menu change, loss of focus or an application exit.
    [self stop];
    if (token != atomic_load(&generation)) return YES;
    if (![next startAtTime:CHHapticTimeImmediate error:error]) return NO;
    _player = next;
    return YES;
}
@end

static __weak GCController *owner;
static EdinmapGrip *left, *right, *combined;
static atomic_bool enabled;

// All engine and player state is owned by feedbackQueue.
static void releaseOutputs(dispatch_group_t group) API_AVAILABLE(macos(11.0)) {
    [left shutdown:group];
    [right shutdown:group];
    [combined shutdown:group];
    left = nil;
    right = nil;
    combined = nil;
    owner = nil;
}

// Stop even a settings preview, which has no gameplay adapter to drop.
// Wait for outstanding engine stops without hanging the UI on a lost device.
void edinmap_set_rumble_enabled(bool allow) {
    atomic_store(&enabled, false);
    atomic_fetch_add(&generation, 1);
    if (@available(macOS 11.0, *)) {
        dispatch_group_t done = dispatch_group_create();
        dispatch_group_async(done, feedbackQueue(), ^{ releaseOutputs(done); });
        if (dispatch_group_wait(done, dispatch_time(DISPATCH_TIME_NOW, 350 * NSEC_PER_MSEC))) {
            NSLog(@"Timed out waiting for controller shutdown");
        }
    }
    atomic_store(&enabled, allow);
}

void edinmap_rumble(float strong, float weak, float seconds, bool preview) {
    if (@available(macOS 11.0, *)) {
        if (!atomic_load(&enabled)) return;
        GCController *controller = preview ? activeController() : selected;
        GCDeviceHaptics *device = controller.haptics;
        unsigned token = atomic_fetch_add(&generation, 1) + 1;
        float duration = fminf(seconds, maxDuration);
        float l = fminf(1, fmaxf(0, strong));
        float r = fminf(1, fmaxf(0, weak));
        dispatch_async(feedbackQueue(), ^{
            static NSTimeInterval lastWarning;
            if (token != atomic_load(&generation) || !atomic_load(&enabled)) return;
            if (!device || owner != controller) releaseOutputs(nil);
            if (!device) return;
            if (duration <= 0 || (!l && !r)) {
                [left stop];
                [right stop];
                [combined stop];
                return;
            }
            if (!owner) {
                owner = controller;
                NSSet *locations = device.supportedLocalities;
                if ([locations containsObject:GCHapticsLocalityLeftHandle] &&
                    [locations containsObject:GCHapticsLocalityRightHandle]) {
                    left = [[EdinmapGrip alloc] initWithDevice:device locality:GCHapticsLocalityLeftHandle];
                    right = [[EdinmapGrip alloc] initWithDevice:device locality:GCHapticsLocalityRightHandle];
                }
            }
            NSError *error = nil;
            BOOL ok = left && right && [left play:l seconds:duration token:token error:&error]
                && [right play:r seconds:duration token:token error:&error];
            if (!ok) {
                [left shutdown:nil];
                [right shutdown:nil];
                left = nil;
                right = nil;
                if (!combined) {
                    if ([device.supportedLocalities containsObject:GCHapticsLocalityHandles]) {
                        combined = [[EdinmapGrip alloc] initWithDevice:device locality:GCHapticsLocalityHandles];
                    }
                    if (!combined) combined = [[EdinmapGrip alloc] initWithDevice:device locality:GCHapticsLocalityDefault];
                }
                ok = [combined play:MAX(l, r) seconds:duration token:token error:&error];
            }
            if (!ok) {
                releaseOutputs(nil);
                NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
                if (now - lastWarning > 5) {
                    NSLog(@"Controller vibration failed for %@: %@", controller.productCategory, error);
                    lastWarning = now;
                }
            } else {
                // Back up the pattern's own end time even if the renderer stalls.
                // A later effect owns its own deadline.
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(duration * NSEC_PER_SEC)),
                               feedbackQueue(), ^{
                    if (token != atomic_load(&generation)) return;
                    [left stop];
                    [right stop];
                    [combined stop];
                });
            }
        });
    }
}

// Poll the OS-paired controller on the window thread. No discovery or pairing.
int edinmap_gamepad(float *axes) {
    @autoreleasepool {
        GCController *controller = activeController();
        GCExtendedGamepad *pad = controller.extendedGamepad;
        if (selected != controller) {
            selected = controller;
            return -1; // force a new neutral sample on controller replacement
        }
        if (!pad) return -1;
        axes[0] = pad.leftThumbstick.xAxis.value;
        axes[1] = pad.leftThumbstick.yAxis.value;
        axes[2] = pad.rightThumbstick.xAxis.value;
        axes[3] = pad.rightTrigger.value;
        axes[4] = pad.leftTrigger.value;
        axes[5] = pad.dpad.xAxis.value;
        axes[6] = pad.dpad.yAxis.value;
        axes[7] = pad.rightThumbstick.yAxis.value;
        return pad.buttonA.isPressed | (pad.buttonB.isPressed << 1)
            | (pad.buttonY.isPressed << 2) | (pad.leftShoulder.isPressed << 3)
            | (pad.rightShoulder.isPressed << 4)
            | (pad.buttonX.isPressed << 5) | (pad.leftThumbstickButton.isPressed << 6);
    }
}
