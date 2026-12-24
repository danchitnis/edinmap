import CryptoKit
// Native pack preprocessing. Run with swiftc -O. No imagery or external inputs.
import Foundation
import Metal
import zlib

struct Pack: Decodable {
  struct Grid: Decodable { let west, north, span, cols, rows: Int }
  let grid: Grid
  let horizon, revision: String
}
struct Grid {
  var origin: SIMD2<Float>
  var size: SIMD2<UInt32>
  var bins: UInt32
  var y0: UInt32
  var pitch: Float
}
func inflateGzip(_ data: Data) -> Data {
  let n = Int(
    data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: data.count - 4, as: UInt32.self) })
  precondition(n > 0 && n <= 64 << 20)
  var dst = Data(count: n)
  var stream = z_stream()
  precondition(inflateInit2_(&stream, 31, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK)
  defer { inflateEnd(&stream) }
  dst.withUnsafeMutableBytes { output in
    data.withUnsafeBytes { input in
      stream.next_in = UnsafeMutablePointer(mutating: input.bindMemory(to: UInt8.self).baseAddress!)
      stream.avail_in = UInt32(input.count)
      stream.next_out = output.bindMemory(to: UInt8.self).baseAddress!
      stream.avail_out = UInt32(n)
      precondition(inflate(&stream, Z_FINISH) == Z_STREAM_END && stream.total_out == n)
    }
  }
  return dst
}
func sha(_ bytes: Data) -> String {
  SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
}
guard CommandLine.arguments.count == 5, let device = MTLCreateSystemDefaultDevice(),
  device.supportsRaytracing, let queue = device.makeCommandQueue()
else {
  fatalError("Expected PACK HEADS.gz transport.metal OUTPUT on a ray-tracing Mac")
}
let root = URL(fileURLWithPath: CommandLine.arguments[1])
let pack = try JSONDecoder().decode(
  Pack.self, from: Data(contentsOf: root.appendingPathComponent("city.json")))
let g = pack.grid
let width = g.cols * g.span
let height = g.rows * g.span
let horizon = try Data(contentsOf: root.appendingPathComponent("horizon.bin"))
precondition(sha(horizon) == pack.horizon && horizon.prefix(4) == Data("HZN1".utf8))
let lightFile = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
let lights = inflateGzip(lightFile)
precondition(lights.count % 24 == 0)
let colCount = (width + 31) / 32 + 2
var cells = [[SIMD4<Float>]](repeating: [], count: colCount * ((height + 31) / 32 + 2))
lights.withUnsafeBytes { data in
  for base in stride(from: 0, to: data.count, by: 24) {
    func val(_ i: Int) -> Float { data.loadUnaligned(fromByteOffset: base + i, as: Float.self) }
    let v = SIMD4<Float>(val(0), val(4), val(8), 1)
    let col = max(0, min(colCount - 3, Int(v.x - Float(g.west)) / 32))
    let row = max(0, min(cells.count / colCount - 3, Int(v.z - Float(g.north)) / 32))
    cells[(row + 1) * colCount + col + 1].append(v)
  }
}
var heads = [SIMD4<Float>]()
var offsets = [UInt32]()
for cell in cells {
  offsets.append(UInt32(heads.count))
  heads.append(contentsOf: cell)
}
offsets.append(UInt32(heads.count))
let source = try String(contentsOfFile: CommandLine.arguments[3], encoding: .utf8)
let library = try device.makeLibrary(source: source, options: nil)
let pipeline = try device.makeComputePipelineState(
  function: library.makeFunction(name: "transport")!)
func buffer(_ bytes: UnsafeRawBufferPointer) -> MTLBuffer {
  device.makeBuffer(bytes: bytes.baseAddress!, length: bytes.count, options: .storageModeShared)!
}
let lamps = heads.withUnsafeBytes(buffer)
let spans = offsets.withUnsafeBytes(buffer)
var vertices = Data()
var indices = [UInt32]()
func word(_ data: Data, _ at: Int) -> Int {
  Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: at, as: UInt32.self) })
}
var pos = 8
for tile in 0..<(g.rows * g.cols) {
  precondition(word(horizon, pos) == tile)
  let end = pos + 8 + word(horizon, pos + 4)
  let raw = inflateGzip(horizon.subdata(in: pos + 8..<end))
  let nv = word(raw, 0)
  let ni = word(raw, 4)
  let offset = 8 + 16 * nv
  let first = UInt32(vertices.count / 16)
  precondition(offset + 4 * ni == raw.count && ni % 3 == 0)
  vertices.append(raw[8..<offset])
  raw.withUnsafeBytes { buf in
    for i in 0..<ni {
      let index = buf.loadUnaligned(fromByteOffset: offset + i * 4, as: UInt32.self)
      precondition(index < nv)
      indices.append(first + index)
    }
  }
  pos = end
}
precondition(pos == horizon.count)
let geom = MTLAccelerationStructureTriangleGeometryDescriptor()
geom.vertexBuffer = vertices.withUnsafeBytes(buffer)
geom.vertexStride = 16
geom.vertexFormat = .float3
geom.indexBuffer = indices.withUnsafeBytes(buffer)
geom.indexType = .uint32
geom.triangleCount = indices.count / 3
geom.opaque = true
let desc = MTLPrimitiveAccelerationStructureDescriptor()
desc.geometryDescriptors = [geom]
let sizes = device.accelerationStructureSizes(descriptor: desc)
print(
  device.name, geom.triangleCount, "triangles", heads.count, "heads",
  sizes.accelerationStructureSize, "AS bytes")
let city = device.makeAccelerationStructure(size: sizes.accelerationStructureSize)!
func run(_ cmd: MTLCommandBuffer) -> Double {
  cmd.commit()
  cmd.waitUntilCompleted()
  if let e = cmd.error { fatalError(e.localizedDescription) }
  return (cmd.gpuEndTime - cmd.gpuStartTime) * 1000
}
let build = queue.makeCommandBuffer()!
let builder = build.makeAccelerationStructureCommandEncoder()!
builder.build(
  accelerationStructure: city, descriptor: desc,
  scratchBuffer: device.makeBuffer(
    length: sizes.buildScratchBufferSize, options: .storageModePrivate)!, scratchBufferOffset: 0)
builder.endEncoding()
print("Build ms", run(build))
let w = g.cols * 200
let h = g.rows * 200
var grid = Grid(
  origin: SIMD2(Float(g.west), Float(g.north)), size: SIMD2(UInt32(w), UInt32(h)),
  bins: UInt32(colCount), y0: 0, pitch: Float(g.span) / 200)
let out = device.makeBuffer(length: w * h * 4, options: .storageModeShared)!
var trace = 0.0
for y in stride(from: 0, to: h, by: 64) {
  grid.y0 = UInt32(y)
  let cmd = queue.makeCommandBuffer()!
  let pass = cmd.makeComputeCommandEncoder()!
  pass.setComputePipelineState(pipeline)
  pass.setAccelerationStructure(city, bufferIndex: 0)
  for (i, b) in [lamps, spans, out].enumerated() { pass.setBuffer(b, offset: 0, index: i + 1) }
  pass.setBytes(&grid, length: MemoryLayout<Grid>.stride, index: 4)
  pass.dispatchThreads(
    MTLSize(width: w, height: min(64, h - y), depth: 1),
    threadsPerThreadgroup: MTLSize(width: 16, height: 8, depth: 1))
  pass.endEncoding()
  trace += run(cmd)
}
print(w, h, "texels, trace ms", trace)
var result = Data(("LIT1" + pack.revision + pack.horizon).utf8)
result.append(lights)
result.append(out.contents().assumingMemoryBound(to: UInt8.self), count: out.length)
print("SHA-256", sha(result))
try result.write(to: URL(fileURLWithPath: CommandLine.arguments[4]), options: .atomic)
