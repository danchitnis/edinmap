// Bake the validated EDM1 triangle stream once, independently of camera and time.
import Foundation
import Metal

guard CommandLine.arguments.count == 4, let device = MTLCreateSystemDefaultDevice(),
  device.supportsRaytracing, let queue = device.makeCommandQueue()
else { fatalError("Expected BEAMS floodlights.metal OUTPUT on a ray-tracing Mac") }
let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]), options: .mappedIfSafe)
func word(_ at: Int) -> Int {
  Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: at, as: UInt32.self) })
}
let layers = word(36), side = word(40), start = 44 + layers * 48
precondition(data.prefix(4) == Data("FLD2".utf8) && start < data.count && (data.count - start) % 72 == 0)
func buffer(_ range: Range<Int>) -> MTLBuffer {
  data.withUnsafeBytes {
    device.makeBuffer(bytes: $0.baseAddress! + range.lowerBound, length: range.count,
                      options: .storageModeShared)!
  }
}
let geometry = MTLAccelerationStructureTriangleGeometryDescriptor()
geometry.vertexBuffer = buffer(start..<data.count)
geometry.vertexStride = 24
geometry.vertexFormat = .float3
geometry.triangleCount = (data.count - start) / 72
geometry.opaque = true
let descriptor = MTLPrimitiveAccelerationStructureDescriptor()
descriptor.geometryDescriptors = [geometry]
let sizes = device.accelerationStructureSizes(descriptor: descriptor)
let mesh = device.makeAccelerationStructure(size: sizes.accelerationStructureSize)!
let cmd = queue.makeCommandBuffer()!
let builder = cmd.makeAccelerationStructureCommandEncoder()!
builder.build(accelerationStructure: mesh, descriptor: descriptor,
              scratchBuffer: device.makeBuffer(length: sizes.buildScratchBufferSize, options: .storageModePrivate)!,
              scratchBufferOffset: 0)
builder.endEncoding()
let source = try String(contentsOfFile: CommandLine.arguments[2], encoding: .utf8)
let library = try device.makeLibrary(source: source, options: nil)
let pipeline = try device.makeComputePipelineState(function: library.makeFunction(name: "visibility")!)
let depth = device.makeBuffer(length: side * side * layers * 2, options: .storageModeShared)!
let pass = cmd.makeComputeCommandEncoder()!
pass.setComputePipelineState(pipeline)
pass.setAccelerationStructure(mesh, bufferIndex: 0)
let beams = buffer(44..<start)
pass.setBuffer(beams, offset: 0, index: 1)
pass.setBuffer(depth, offset: 0, index: 2)
pass.dispatchThreads(MTLSize(width: side, height: side, depth: layers),
                     threadsPerThreadgroup: MTLSize(width: 8, height: 8, depth: 1))
let reflection = try device.makeComputePipelineState(function: library.makeFunction(name: "bridge")!)
let colour = device.makeBuffer(length: 4096 * 256 * 2 * 4, options: .storageModeShared)!
pass.setComputePipelineState(reflection)
pass.setBuffer(colour, offset: 0, index: 2)
pass.setBuffer(geometry.vertexBuffer, offset: 0, index: 3)
var count = UInt32(layers)
pass.setBytes(&count, length: 4, index: 4)
pass.dispatchThreads(MTLSize(width: 4096, height: 256, depth: 2),
                     threadsPerThreadgroup: MTLSize(width: 8, height: 8, depth: 1))
pass.endEncoding()
cmd.commit()
cmd.waitUntilCompleted()
if let error = cmd.error { throw error }
var output = data.prefix(44)
output.append(depth.contents().assumingMemoryBound(to: UInt8.self), count: depth.length)
output.append(colour.contents().assumingMemoryBound(to: UInt8.self), count: colour.length)
try output.write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
print(device.name, geometry.triangleCount, "triangles", side * side * layers, "landmark rays")
