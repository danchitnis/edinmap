// The Core Bluetooth queue is independent of frame presentation. All
// operations share one serial queue. No pairing or control on app launch.
#import <Foundation/Foundation.h>
#import <CoreBluetooth/CoreBluetooth.h>
#import <QuartzCore/CAMediaTiming.h>

static CBUUID *uuid(NSString *s) { return [CBUUID UUIDWithString:s]; }
static dispatch_queue_t queue;
@interface RideCentral:NSObject<CBCentralManagerDelegate,CBPeripheralDelegate>
@property CBCentralManager *central;
@property CBPeripheral *device;
@property NSMutableArray<CBPeripheral *> *found;
@property CBCharacteristic *point;
@property NSMutableArray<NSArray *> *events;
@property NSData *minimum;
@property BOOL supports, scanning, engaged, busy;
@property NSTimeInterval heartbeat;
@property dispatch_source_t watchdog;
@end

@implementation RideCentral
- (void)emit:(int)kind data:(NSData *)value {
    if(self.events.count>=128) [self.events removeObjectAtIndex:0];
    [self.events addObject:@[@(kind),value]];
}
- (void)status:(NSString *)s { [self emit:1 data:[s dataUsingEncoding:NSUTF8StringEncoding]]; }
- (void)disconnect {
    [self.central stopScan];
    self.scanning=NO;
    if(self.device) [self.central cancelPeripheralConnection:self.device];
    self.device=nil; self.point=nil; self.minimum=nil;
    self.supports=self.engaged=self.busy=NO;
    [self.found removeAllObjects];
    [self emit:2 data:NSData.data];
}
- (void)fail:(NSString *)message { [self disconnect]; [self status:message]; }
- (void)scan {
    if (self.central.state!=CBManagerStatePoweredOn) return;
    [self.central scanForPeripheralsWithServices:@[uuid(@"1826")] options:nil];
    [self status:@"Choose your trainer"];
}
- (void)centralManagerDidUpdateState:(CBCentralManager *)central {
    if(central.state==CBManagerStatePoweredOn){if(self.scanning)[self scan];}
    else if(central.state!=CBManagerStateUnknown) [self fail:@"Bluetooth unavailable · Check permissions"];
}
- (void)centralManager:(CBCentralManager *)c didDiscoverPeripheral:(CBPeripheral *)p advertisementData:(NSDictionary *)ad RSSI:(NSNumber *)rssi {
    if(!self.scanning || [self.found containsObject:p])return;
    [self.found addObject:p];
    NSString *name=p.name ?: ad[CBAdvertisementDataLocalNameKey] ?: @"Fitness machine";
    [self emit:3 data:[[NSString stringWithFormat:@"%@ · %@",name,[p.identifier.UUIDString substringToIndex:4]] dataUsingEncoding:NSUTF8StringEncoding]];
}
- (void)centralManager:(CBCentralManager *)c didConnectPeripheral:(CBPeripheral *)p {
    if(p!=self.device)return;
    p.delegate=self;
    [p discoverServices:@[uuid(@"1826"),uuid(@"1818"),uuid(@"181C")]];
}
- (void)centralManager:(CBCentralManager *)c didDisconnectPeripheral:(CBPeripheral *)p error:(NSError *)error {
    if(p==self.device)[self fail:@"Disconnected · Check trainer load"];
}
- (void)centralManager:(CBCentralManager *)c didFailToConnectPeripheral:(CBPeripheral *)p error:(NSError *)error {
    if(p==self.device)[self fail:@"Connection failed"];
}
- (void)peripheral:(CBPeripheral *)p didDiscoverServices:(NSError *)error {
    if(p!=self.device)return;
    if(error || !p.services.count){[self fail:@"Trainer service unavailable"];return;}
    BOOL fitness=NO;
    for(CBService *service in p.services) {
        if([service.UUID isEqual:uuid(@"1826")])fitness=YES;
        [p discoverCharacteristics:nil forService:service];
    }
    if(!fitness)[self fail:@"Fitness machine service unavailable"];
}
- (void)peripheral:(CBPeripheral *)p didDiscoverCharacteristicsForService:(CBService *)service error:(NSError *)error {
    if(p!=self.device)return;
    if(error){if([service.UUID isEqual:uuid(@"1826")])[self fail:@"Trainer discovery failed"];return;}
    if([service.UUID isEqual:uuid(@"1826")]){
        NSArray *ids=[service.characteristics valueForKey:@"UUID"];
        for(NSString *s in @[@"2ACC",@"2AD6",@"2AD9",@"2AD2"]){
            if(![ids containsObject:uuid(s)]){[self fail:@"Required trainer feature missing"];return;}
        }
    }
    for(CBCharacteristic *ch in service.characteristics){
        NSString *key=ch.UUID.UUIDString;
        if([key isEqual:@"2A98"] && [service.UUID isEqual:uuid(@"181C")] && (ch.properties & CBCharacteristicPropertyRead))
            [p readValueForCharacteristic:ch];
        if([key isEqual:@"2ACC"]||[key isEqual:@"2AD6"]||[key isEqual:@"2AD8"]) [p readValueForCharacteristic:ch];
        if([key isEqual:@"2AD9"]||[key isEqual:@"2AD2"]||[key isEqual:@"2ADA"]||[key isEqual:@"2A63"])
            [p setNotifyValue:YES forCharacteristic:ch];
    }
}
- (void)peripheral:(CBPeripheral *)p didUpdateNotificationStateForCharacteristic:(CBCharacteristic *)ch error:(NSError *)error {
    if(p!=self.device)return;
    if(error || !ch.isNotifying){if(![ch.UUID isEqual:uuid(@"2A63")] && ![ch.UUID isEqual:uuid(@"2ADA")])[self fail:@"Notifications unavailable"];return;}
    if([ch.UUID isEqual:uuid(@"2AD9")]){ self.point=ch;[self ready]; }
}
- (void)ready {
    if(self.minimum && self.point && self.supports){
        [self emit:0x2ad6 data:self.minimum];
        [self status:@"Trainer connected"];
    }
}
- (void)peripheral:(CBPeripheral *)p didUpdateValueForCharacteristic:(CBCharacteristic *)ch error:(NSError *)error {
    if(p!=self.device)return;
    if(error || !ch.value)return;
    NSData *data=ch.value;
    const uint8_t *d=data.bytes;
    int key=(int)strtol(ch.UUID.UUIDString.UTF8String,NULL,16);
    if(key==0x2acc){
        [self emit:key data:data];
        self.supports=data.length>=8 && (d[4]&4) && (d[5]&32);
        if(!self.supports){[self fail:@"Trainer lacks simulation or resistance control"];return;}
        [self ready];
    }else if(key==0x2ad6){self.minimum=data;[self ready];}
    else {
        if(key==0x2ad9 && data.length>=3 && d[0]==128){
            self.busy=NO;
            if(d[1]==4 && d[2]==1)self.engaged=NO;
        }
        [self emit:key data:data];
    }
}
- (void)peripheral:(CBPeripheral *)p didWriteValueForCharacteristic:(CBCharacteristic *)ch error:(NSError *)error {
    if(p==self.device && error)[self fail:@"Write failed · Check trainer load"];
}
- (void)write:(NSData *)command {
    if(!self.point)return;
    self.busy=YES;
    uint8_t op=((const uint8_t *)command.bytes)[0];
    if(op==17 || op==5) self.engaged=YES;
    [self.device writeValue:command forCharacteristic:self.point type:CBCharacteristicWriteWithResponse];
}
- (void)check {
    if(!self.engaged||self.busy||NSProcessInfo.processInfo.systemUptime-self.heartbeat<2.5)return;
    // If the presentation thread has stalled, release only to the minimum
    // validated by the Rust controller before it started the session.
    NSMutableData *cmd=[NSMutableData dataWithBytes:"\x04" length:1];
    [cmd appendData:[self.minimum subdataWithRange:NSMakeRange(0,self.minimum.length/3)]];
    [self write:cmd];
    [self emit:4 data:NSData.data];
}
@end

static RideCentral *ride;
void bike_scan(void){
    static dispatch_once_t once;
    dispatch_once(&once,^{
        queue=dispatch_queue_create("org.edinmap.cycling",DISPATCH_QUEUE_SERIAL);
        ride=[RideCentral new];
        ride.found=[NSMutableArray array]; ride.events=[NSMutableArray array];
        ride.watchdog=dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER,0,0,queue);
        dispatch_source_set_timer(ride.watchdog,dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC),NSEC_PER_SEC/5,0);
        dispatch_source_set_event_handler(ride.watchdog,^{[ride check];});
        dispatch_resume(ride.watchdog);
    });
    dispatch_async(queue,^{
        [ride.events removeAllObjects];
        ride.scanning=YES;
        if(!ride.central)ride.central=[[CBCentralManager alloc] initWithDelegate:ride queue:queue];
        else if(ride.central.state==CBManagerStatePoweredOn)[ride scan];
        else [ride fail:@"Check Bluetooth permissions"];
    });
}
void bike_choose(unsigned index){
    dispatch_async(queue,^{
        if(!ride.scanning||index>=ride.found.count)return;
        ride.scanning=NO;
        [ride.central stopScan];
        ride.device=ride.found[index];
        [ride status:@"Connecting…"];
        [ride.central connectPeripheral:ride.device options:nil];
    });
}
void bike_disconnect(void){if(queue)dispatch_async(queue,^{[ride disconnect];});}
void bike_write(const uint8_t *p,unsigned size){
    NSData *cmd=[NSData dataWithBytes:p length:size];
    if(queue)dispatch_async(queue,^{[ride write:cmd];});
}
int bike_event(uint8_t *buffer,unsigned *size){
    if(!queue)return 0;
    __block int kind=0;
    dispatch_sync(queue,^{
        ride.heartbeat=NSProcessInfo.processInfo.systemUptime;
        NSArray *pair=ride.events.firstObject;
        if(pair){
            kind=[pair[0] intValue];
            NSData *data=pair[1];
            *size=(unsigned)MIN(data.length,128);
            [data getBytes:buffer length:*size];
            [ride.events removeObjectAtIndex:0];
        }
    });
    return kind;
}
