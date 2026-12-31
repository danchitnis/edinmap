// Exercise the Core Haptics bridge without discovering or moving a real pad.
// xcrun clang -fblocks -fobjc-arc -framework GameController -framework Foundation \
//   -framework CoreHaptics tests/gamepad.m -o build/test-gamepad && build/test-gamepad
#import "../controllers/gamepad.m"
#import <assert.h>
#import <unistd.h>

// Only standard players exist here. An advanced player failed on Xbox even
// though the same device accepted standard continuous patterns.
@interface TestMotor : NSObject
@property BOOL playsHapticsOnly, autoShutdownEnabled, failStart;
@property int starts, shutdowns, stops;
@property double duration;
@end

@implementation TestMotor
- (BOOL)startAndReturnError:(NSError **)error { return !self.failStart; }
- (void)stopWithCompletionHandler:(void (^)(NSError *))handler {
    self.shutdowns++;
    if (handler) handler(nil);
}
- (id)createPlayerWithPattern:(CHHapticPattern *)pattern error:(NSError **)error {
    assert(pattern.duration > 0 && pattern.duration <= maxDuration + 0.00001);
    self.duration = pattern.duration;
    return self;
}
- (BOOL)startAtTime:(double)time error:(NSError **)error {
    self.starts++;
    return YES;
}
- (BOOL)stopAtTime:(double)time error:(NSError **)error {
    self.stops++;
    return YES;
}
@end

@interface TestPad : NSObject
@property(nonatomic,strong) NSDictionary *motors;
@end
@implementation TestPad
- (NSString *)productCategory { return @"Xbox One"; }
- (id)haptics { return self; }
- (NSSet *)supportedLocalities { return [NSSet setWithArray:self.motors.allKeys]; }
- (id)createEngineWithLocality:(id)locality { return self.motors[locality]; }
@end

static void sendLevels(float left, float right) {
    edinmap_rumble(left, right, (left || right) ? 0.5 : 0, false);
    dispatch_sync(feedbackQueue(), ^{});
}

int main(void) {
    @autoreleasepool {
        TestMotor *left = [TestMotor new], *right = [TestMotor new], *both = [TestMotor new];
        TestPad *pad = [TestPad new];
        pad.motors = @{GCHapticsLocalityLeftHandle:left, GCHapticsLocalityRightHandle:right,
                       GCHapticsLocalityHandles:both};
        selected = (GCController *)pad;
        // The pattern carries the actual level, with no minimum or gain.
        for (int i = 1; i <= 100; i++) {
            float level = i / 100.f;
            CHHapticEvent *event = gripEvent(level, 0.082f);
            assert(event.eventParameters.firstObject.value == level);
            assert(fabs(event.duration - 0.082) < 1e-5);
        }
        sendLevels(1, 1);
        assert(!left.starts && !right.starts);
        edinmap_set_rumble_enabled(true);
        sendLevels(0.2, 0);
        assert(left.starts == 1 && !right.starts);
        assert(fabs(left.duration - maxDuration) < 1e-5);
        usleep(260000);
        dispatch_sync(feedbackQueue(), ^{});
        assert(left.stops == 1);
        sendLevels(0, 0.18);
        assert(left.starts == 1 && right.starts == 1);
        sendLevels(0.15, 0.18);
        assert(right.stops == 1);
        edinmap_set_rumble_enabled(false);
        assert(left.starts == left.stops && right.starts == right.stops);
        assert(left.shutdowns == 1 && right.shutdowns == 1);
        sendLevels(1, 1);
        assert(left.starts == 2 && right.starts == 2);
        // Invalidate a command queued behind a busy controller on quit.
        edinmap_set_rumble_enabled(true);
        dispatch_semaphore_t ready = dispatch_semaphore_create(0);
        dispatch_async(feedbackQueue(), ^{
            dispatch_semaphore_wait(ready, DISPATCH_TIME_FOREVER);
        });
        edinmap_rumble(0.5, 0.5, 0.1, false);
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 40 * NSEC_PER_MSEC),
                       dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0), ^{
            dispatch_semaphore_signal(ready);
        });
        edinmap_set_rumble_enabled(false);
        assert(left.starts == 2 && right.starts == 2 && !both.starts);
        edinmap_set_rumble_enabled(true);
        right.failStart = YES;
        sendLevels(0.3, 0.2);
        assert(both.starts == 1 && left.starts == left.stops);
        sendLevels(0, 0);
        assert(both.stops == 1);
        edinmap_set_rumble_enabled(false);
        assert(both.shutdowns == 1);
        puts("Mock grip levels, duration, isolation, cancellation, shutdown and fallback passed");
    }
}
