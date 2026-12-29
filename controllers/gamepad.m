#import <GameController/GameController.h>

// Poll the OS-paired controller on the window thread. No discovery or pairing.
int edinmap_gamepad(float *axes) {
    @autoreleasepool {
        GCExtendedGamepad *pad = GCController.current.extendedGamepad;
        if (!pad) {
            for (GCController *controller in GCController.controllers) {
                pad = controller.extendedGamepad;
                if (pad) break;
            }
        }
        if (!pad) return -1;
        axes[0] = pad.leftThumbstick.xAxis.value;
        axes[1] = pad.leftThumbstick.yAxis.value;
        axes[2] = pad.rightThumbstick.xAxis.value;
        axes[3] = pad.rightTrigger.value;
        axes[4] = pad.leftTrigger.value;
        axes[5] = pad.dpad.xAxis.value;
        axes[6] = pad.dpad.yAxis.value;
        return pad.buttonA.isPressed | (pad.buttonB.isPressed << 1)
            | (pad.buttonY.isPressed << 2) | (pad.leftShoulder.isPressed << 3)
            | (pad.rightShoulder.isPressed << 4);
    }
}
