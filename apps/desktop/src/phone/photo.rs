// Take pixels from the clean scene before egui draws the handset and guides.
// Preserve the same credited RGB image for review, the thumbnail and export.
use ab_glyph::{point, Font, FontRef, ScaleFont};
use anyhow::{Context, Result};
use flate2::{write::ZlibEncoder, Compression, Crc};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub(super) struct Photo {
    pub texture: egui::TextureHandle,
    pub zoom: f32,
    size: [u32; 2],
    rgb: Vec<u8>,
}
impl Photo {
    pub fn new(
        ctx: &egui::Context,
        size: [u32; 2],
        mut rgb: Vec<u8>,
        name: &str,
        zoom: f32,
    ) -> Self {
        let [w, h] = size.map(|n| n as usize);
        let text=format!("{name} Map   ·   © OpenStreetMap contributors   ·   Scottish Govt LiDAR   ·   EU Copernicus Land   ·   City of Edinburgh Council / OS");
        let face = FontRef::try_from_slice(epaint_default_fonts::UBUNTU_LIGHT)
            .expect("Bundled interface font");
        let measure = face.as_scaled(16.);
        let width: f32 = text
            .chars()
            .map(|ch| measure.h_advance(measure.glyph_id(ch)))
            .sum();
        let px = (h as f32 / 64.).clamp(14., 40.).min(w as f32 * 15. / width);
        let font = face.as_scaled(px);
        let mut pen = point(w as f32 - width * px / 16. - px, h as f32 - px);
        for ch in text.chars() {
            let mut glyph = font.scaled_glyph(ch);
            glyph.position = pen;
            pen.x += font.h_advance(glyph.id);
            if let Some(g) = face.outline_glyph(glyph) {
                let bounds = g.px_bounds();
                for (offset, value) in [(1, 0.), (0, 250.)] {
                    g.draw(|x, y, alpha| {
                        let x = x as i32 + bounds.min.x as i32 + offset;
                        let y = y as i32 + bounds.min.y as i32 + offset;
                        if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
                            return;
                        }
                        let i = 3 * (y as usize * w + x as usize);
                        for v in &mut rgb[i..i + 3] {
                            *v = (*v as f32 * (1. - alpha) + value * alpha) as u8
                        }
                    });
                }
            }
        }
        let texture = ctx.load_texture(
            "Walking photo",
            egui::ColorImage::from_rgb([w, h], &rgb),
            egui::TextureOptions::LINEAR,
        );
        Self {
            texture,
            zoom,
            size,
            rgb,
        }
    }
    pub fn save(&self, folder: &Path) -> Result<PathBuf> {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis();
        let path = folder.join(format!("Edinmap-{stamp}-{:.1}x.png", self.zoom));
        let bytes = png(self.size, &self.rgb)?;
        fs::create_dir_all(folder).context("Could not create the photo folder")?;
        fs::File::create_new(&path)?.write_all(&bytes)?;
        Ok(path)
    }
}
// RGB8, unfiltered scanlines. The existing city codec provides zlib and CRC.
fn png([w, h]: [u32; 2], rgb: &[u8]) -> Result<Vec<u8>> {
    anyhow::ensure!(
        w > 0 && h > 0 && rgb.len() == w as usize * h as usize * 3,
        "Invalid photo size"
    );
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |kind: &[u8; 4], data: &[u8]| {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let mut crc = Crc::new();
        crc.update(kind);
        crc.update(data);
        out.extend_from_slice(&crc.sum().to_be_bytes());
    };
    let mut header = [0u8; 13];
    header[..4].copy_from_slice(&w.to_be_bytes());
    header[4..8].copy_from_slice(&h.to_be_bytes());
    header[8] = 8;
    header[9] = 2;
    chunk(b"IHDR", &header);
    let mut data = ZlibEncoder::new(Vec::new(), Compression::fast());
    for row in rgb.chunks_exact(w as usize * 3) {
        data.write_all(&[0])?;
        data.write_all(row)?;
    }
    chunk(b"IDAT", &data.finish()?);
    chunk(b"IEND", &[]);
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn png_preserves_scanlines() {
        use std::io::Read;
        let data = png([1, 2], &[255, 0, 0, 0, 0, 255]).unwrap();
        let mut rows = vec![];
        flate2::read::ZlibDecoder::new(&data[41..])
            .read_to_end(&mut rows)
            .unwrap();
        assert_eq!(rows, [0, 255, 0, 0, 0, 0, 0, 255]);
        assert!(png([2, 2], &[]).is_err());
    }
}
