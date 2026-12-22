// HZN1 has one indexed mesh per full-resolution cell, in grid order.
// Decode and upload a single cell at a time to limit peak CPU memory.
use crate::city::City;
use anyhow::{ensure, Context, Result};
use flate2::read::GzDecoder;
use sha2::{Digest, Sha256};
use std::{fs, io::Read};

fn word(input: &mut &[u8]) -> Result<usize> {
    let mut bytes = [0; 4];
    input.read_exact(&mut bytes)?;
    Ok(u32::from_le_bytes(bytes) as usize)
}

fn geometry(mut cell: &[u8]) -> Result<(&[u8], &[u8])> {
    let vertices = word(&mut cell)?;
    let indices = word(&mut cell)?;
    ensure!(
        vertices > 0
            && indices > 0
            && indices.is_multiple_of(3)
            && cell.len() == vertices * 16 + indices * 4,
        "Invalid horizon geometry"
    );
    let (v, i) = cell.split_at(vertices * 16);
    ensure!(
        i.as_chunks::<4>()
            .0
            .iter()
            .all(|&idx| (u32::from_le_bytes(idx) as usize) < vertices),
        "Invalid horizon index"
    );
    ensure!(
        v.as_chunks::<16>().0.iter().all(|xyz| xyz[..12]
            .as_chunks::<4>()
            .0
            .iter()
            .all(|&c| f32::from_le_bytes(c).is_finite())),
        "Invalid horizon position"
    );
    Ok((v, i))
}

impl City {
    pub fn visit_horizon(&self, mut visit: impl FnMut(i32, &[u8], &[u8])) -> Result<()> {
        let Some(hash) = &self.horizon else {
            return Ok(());
        };
        let path = self.root.join("horizon.bin");
        ensure!(
            fs::metadata(&path)
                .context("Missing horizon.bin. Extract the complete city release.")?
                .len()
                <= 512 << 20,
            "Oversized horizon"
        );
        let bytes = fs::read(path)?;
        ensure!(
            format!("{:x}", Sha256::digest(&bytes)) == *hash,
            "Damaged horizon.bin. Re-extract the matching release."
        );
        let mut input = bytes.strip_prefix(b"HZN1").context("Unsupported horizon")?;
        let count = self.grid.cols * self.grid.rows;
        ensure!(word(&mut input)? == count as usize, "Incomplete horizon");
        let mut cell = Vec::new();
        let mut total = 0;
        for id in 0..count {
            ensure!(
                word(&mut input)? == id as usize && self.has(id),
                "Horizon tile mismatch"
            );
            let len = word(&mut input)?;
            let (chunk, rest) = input
                .split_at_checked(len)
                .context("Missing horizon data")?;
            input = rest;
            cell.clear();
            GzDecoder::new(chunk)
                .take(64 << 20)
                .read_to_end(&mut cell)?;
            total += cell.len();
            ensure!(
                cell.len() < 64 << 20 && total <= 1024 << 20,
                "Oversized horizon geometry"
            );
            let (vertices, indices) = geometry(&cell)?;
            visit(id, vertices, indices);
        }
        ensure!(input.is_empty(), "Trailing horizon data");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validate_indices_lengths_and_positions() {
        let mut cell = [0u8; 68];
        cell[0] = 3;
        cell[4] = 3;
        cell[60] = 1;
        cell[64] = 2;
        assert_eq!(geometry(&cell).unwrap().0.len(), 48);
        assert!(geometry(&cell[..67]).is_err());
        cell[64] = 3;
        assert!(geometry(&cell).is_err());
        cell[64] = 2;
        cell[8..12].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(geometry(&cell).is_err());
    }
}
