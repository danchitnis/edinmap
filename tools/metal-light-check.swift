// Offline Metal feasibility check, independent of the shipping wgpu renderer.
// Usage: swift tools/metal-light-check.swift PACK "Holyrood" OUTPUT.ppm
// Trace the real non-instanced street triangles in the camera's surrounding cells.
// Separate primary and shadow rays from build cost. This is not a full-frame FPS test.
import Foundation
import Metal
import simd

struct Pack: Decodable {
    struct Grid: Decodable { let west, north, span, cols, rows: Int }
    struct View: Decodable { let label: String; let pos: [Float]; let pitch, yaw: Float; let walk: Bool? }
    let grid: Grid
    let views: [View]
}
guard CommandLine.arguments.count == 4, let gpu = MTLCreateSystemDefaultDevice(),
      gpu.supportsRaytracing, let queue = gpu.makeCommandQueue() else {
    fatalError("Pass PACK VIEW OUTPUT.ppm on a Mac with Metal ray tracing")
}
let root = URL(fileURLWithPath: CommandLine.arguments[1])
let pack = try JSONDecoder().decode(Pack.self, from: Data(contentsOf:root.appendingPathComponent("city.json")))
guard let camera = pack.views.first(where: { $0.label == CommandLine.arguments[2] }) else {
    fatalError("Unknown camera")
}
let grid = pack.grid
let col = Int(camera.pos[0] - Float(grid.west)) / grid.span
let row = Int(camera.pos[2] - Float(grid.north)) / grid.span
var vertices = Data()
for y in max(0,row-1)...min(grid.rows-1,row+1) {
    for x in max(0,col-1)...min(grid.cols-1,col+1) {
        let file = root.appendingPathComponent("\(x+y*grid.cols).tile")
        if !FileManager.default.fileExists(atPath:file.path) { continue }
        let unzip = Process(), output = Pipe()
        unzip.executableURL = URL(fileURLWithPath:"/usr/bin/gzip")
        unzip.arguments = ["-dc",file.path]
        unzip.standardOutput = output
        try unzip.run()
        let bytes = output.fileHandleForReading.readDataToEndOfFile()
        unzip.waitUntilExit()
        precondition(unzip.terminationStatus == 0 && bytes.starts(with:Data("EDM1".utf8)))
        let metadata = bytes.withUnsafeBytes { Int($0.loadUnaligned(fromByteOffset:4,as:UInt32.self)) }
        let start = 8 + metadata + 17 * grid.span * grid.span
        precondition(start <= bytes.count && (bytes.count-start) % 72 == 0)
        vertices.append(bytes[start...])
    }
}
let vbo = vertices.withUnsafeBytes { gpu.makeBuffer(bytes:$0.baseAddress!,length:$0.count,options:.storageModeShared)! }
let geometry = MTLAccelerationStructureTriangleGeometryDescriptor()
geometry.vertexBuffer = vbo
geometry.vertexStride = 24
geometry.vertexFormat = .float3
geometry.triangleCount = vertices.count / 72
geometry.opaque = true
let desc = MTLPrimitiveAccelerationStructureDescriptor()
desc.geometryDescriptors = [geometry]
let sizes = gpu.accelerationStructureSizes(descriptor:desc)
let accel = gpu.makeAccelerationStructure(size:sizes.accelerationStructureSize)!
let scratch = gpu.makeBuffer(length:sizes.buildScratchBufferSize, options:.storageModePrivate)!
func run(_ cmd: MTLCommandBuffer) -> Double {
    cmd.commit()
    cmd.waitUntilCompleted()
    if let error = cmd.error { fatalError(error.localizedDescription) }
    return 1000 * (cmd.gpuEndTime - cmd.gpuStartTime)
}
let build = queue.makeCommandBuffer()!
let encoder = build.makeAccelerationStructureCommandEncoder()!
encoder.build(accelerationStructure:accel, descriptor:desc, scratchBuffer:scratch, scratchBufferOffset:0)
encoder.endEncoding()
let buildMS = run(build)
let library = try gpu.makeLibrary(source:"""
#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace raytracing;
struct Vertex { packed_float3 xyz; uint rgb; float2 uv; };
kernel void trace(primitive_acceleration_structure city [[buffer(0)]],
                  device const Vertex* mesh [[buffer(1)]],
                  device packed_uchar3* pixels [[buffer(2)]],
                  constant float4* pose [[buffer(3)]],uint2 xy [[thread_position_in_grid]]) {
  float2 q=(float2(xy)+.5-float2(640,400))/400.*tan(.53);
  ray primary;
  primary.origin=pose[0].xyz;
  primary.direction=normalize(pose[1].xyz+q.x*pose[2].xyz-q.y*pose[3].xyz);
  primary.min_distance=.14;
  primary.max_distance=1200;
  intersector<triangle_data> tracer;
  auto hit=tracer.intersect(primary,city);
  float3 colour=float3(.54,.72,.9);
  if(hit.type==intersection_type::triangle){
    uint i=3*hit.primitive_id;
    float3 a=mesh[i].xyz,b=mesh[i+1].xyz,c=mesh[i+2].xyz;
    float3 n=normalize(cross(b-a,c-a));
    if(dot(n,primary.direction)>0)n=-n;
    ray shadow;
    shadow.origin=primary.origin+hit.distance*primary.direction+.025*n;
    shadow.direction=normalize(float3(.05,.842,.536));
    shadow.min_distance=.02;
    shadow.max_distance=400;
    tracer.accept_any_intersection(true);
    float sun=tracer.intersect(shadow,city).type==intersection_type::none?max(0.f,dot(n,shadow.direction)):0.;
    uint rgb=mesh[i].rgb;
    colour=float3((rgb>>16)&255,(rgb>>8)&255,rgb&255)/255.;
    colour*=.65+.46*sun;
  }
  pixels[xy.y*1280+xy.x]=packed_uchar3(saturate(colour)*255.);
}
""",options:nil)
let pipeline = try gpu.makeComputePipelineState(function:library.makeFunction(name:"trace")!)
let pixels = gpu.makeBuffer(length:1280*800*3,options:.storageModeShared)!
let look = SIMD3<Float>(sin(camera.yaw)*cos(camera.pitch),sin(camera.pitch),-cos(camera.yaw)*cos(camera.pitch))
let right = simd_normalize(simd_cross(look,SIMD3<Float>(0,1,0)))
let eye = SIMD3<Float>(camera.pos[0],camera.pos[1]+(camera.walk==true ? 1.68:0),camera.pos[2])
let pose = [eye,look,right,simd_cross(right,look)]
var samples = [Double]()
for i in 0..<33 {
    let cmd = queue.makeCommandBuffer()!
    let pass = cmd.makeComputeCommandEncoder()!
    pass.setComputePipelineState(pipeline)
    pass.setAccelerationStructure(accel,bufferIndex:0)
    pass.setBuffer(vbo,offset:0,index:1)
    pass.setBuffer(pixels,offset:0,index:2)
    pose.withUnsafeBytes { pass.setBytes($0.baseAddress!,length:$0.count,index:3) }
    pass.dispatchThreads(MTLSize(width:1280,height:800,depth:1),threadsPerThreadgroup:MTLSize(width:16,height:8,depth:1))
    pass.endEncoding()
    let elapsed = run(cmd)
    if i >= 3 { samples.append(elapsed) }
}
samples.sort()
print("\(gpu.name) · \(camera.label) · \(geometry.triangleCount) triangles · AS \(accel.size) bytes · scratch \(scratch.length) bytes · build \(buildMS) ms · primary + shadow median \(samples[15]) ms · p95 \(samples[28]) ms")
var ppm = Data("P6\n1280 800\n255\n".utf8)
ppm.append(Data(bytes:pixels.contents(),count:pixels.length))
try ppm.write(to:URL(fileURLWithPath:CommandLine.arguments[3]),options:.withoutOverwriting)
