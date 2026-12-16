//! Process-local snapshots only. One complete copy and at most one upload,
//! independent of the per-window file queues. The caller holds the Windows lock.
pub(crate) const CHUNK: usize = 256 * 1024;
const LIMIT: usize = 20 * 1024 * 1024;
const TAG: &[u8] = b"/AnnotationClipboard/PAE1/";

#[derive(Default)]
pub(crate) struct Clipboard {
    sequence: u32,
    current: Option<Snapshot>,
    pending: Option<Upload>,
}

struct Snapshot {
    ticket: u32,
    marked: bool,
    bytes: Vec<u8>,
}

struct Upload {
    owner: String,
    size: usize,
    snapshot: Snapshot,
}

impl Clipboard {
    pub fn begin(&mut self, owner: &str, marked: bool) -> Option<u32> {
        self.sequence = self.sequence.checked_add(1)?;
        let ticket = self.sequence;
        self.pending = Some(Upload {
            owner: owner.to_owned(),
            size: 0,
            snapshot: Snapshot {
                ticket,
                marked,
                bytes: Vec::new(),
            },
        });
        Some(ticket)
    }

    pub fn abort(&mut self, owner: &str, ticket: Option<u32>) {
        if self.pending.as_ref().is_some_and(|upload| {
            upload.owner == owner && ticket.map_or(true, |id| id == upload.snapshot.ticket)
        }) {
            self.pending = None;
        }
    }

    pub fn append(
        &mut self,
        owner: &str,
        ticket: u32,
        size: usize,
        offset: usize,
        chunk: &[u8],
    ) -> Option<usize> {
        let upload = self.pending.as_mut()?;
        let bytes = &mut upload.snapshot.bytes;
        if upload.owner != owner
            || upload.snapshot.ticket != ticket
            || size > LIMIT
            || offset >= size
            || offset != bytes.len()
            || (offset != 0 && size != upload.size)
            || chunk.len() != CHUNK.min(size - offset)
        {
            return None;
        }
        upload.size = size;
        bytes.extend_from_slice(chunk);
        if bytes.len() == size {
            let snapshot = self.pending.take()?.snapshot;
            let bytes = &snapshot.bytes;
            // MuPDF validates the object graph before sending and on import.
            if !bytes.starts_with(b"%PDF-")
                || !bytes[..bytes.len().min(512)]
                    .windows(TAG.len())
                    .any(|w| w == TAG)
                || !bytes.ends_with(b"%%EOF\n")
            {
                return None;
            }
            self.current = Some(snapshot);
        }
        Some(offset + chunk.len())
    }

    pub fn info(&self) -> Option<(u32, usize, bool)> {
        let copy = self.current.as_ref()?;
        Some((copy.ticket, copy.bytes.len(), copy.marked))
    }

    pub fn read(&self, ticket: u32, offset: usize) -> Option<&[u8]> {
        let copy = self.current.as_ref()?;
        if copy.ticket != ticket || offset >= copy.bytes.len() || offset % CHUNK != 0 {
            return None;
        }
        Some(&copy.bytes[offset..(offset + CHUNK).min(copy.bytes.len())])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PDF: &[u8] = b"%PDF-1.7\n/AnnotationClipboard/PAE1/AnnotationCount 1\n%%EOF\n";

    #[test]
    fn complete_copy_survives_owner_and_partial_or_failed_replacements() {
        let mut state = Clipboard::default();
        assert_eq!(state.info(), None);
        let first = state.begin("a", true).unwrap();
        assert_eq!(state.append("a", first, PDF.len(), 0, PDF), Some(PDF.len()));
        state.abort("a", None);
        let next = state.begin("b", false).unwrap();
        let block = vec![0; CHUNK];
        assert_eq!(state.append("b", next, LIMIT, 0, &block), Some(CHUNK));
        assert_eq!(state.read(first, 0), Some(PDF));
        assert_eq!(state.append("b", next, LIMIT, 0, &block), None);
        assert_eq!(state.append("b", next, LIMIT - 1, CHUNK, &block), None);
        state.abort("b", None);
        assert_eq!(state.append("b", next, LIMIT, CHUNK, &block), None);
        for invalid in [b"%PDF-1.7\n%%EOF\n".as_slice(), &PDF[..PDF.len() - 1]] {
            let id = state.begin("a", true).unwrap();
            assert_eq!(state.append("a", id, invalid.len(), 0, invalid), None);
        }
        assert_eq!(state.info(), Some((first, PDF.len(), true)));
        assert_eq!(state.read(first, 0), Some(PDF));
        assert_eq!(Clipboard::default().info(), None);
    }

    #[test]
    fn latest_writer_owns_staging_and_reads_cannot_mix_revisions() {
        let mut state = Clipboard::default();
        let old = state.begin("a", true).unwrap();
        let new = state.begin("b", false).unwrap();
        assert_eq!(state.append("a", old, PDF.len(), 0, PDF), None);
        assert_eq!(state.append("a", new, PDF.len(), 0, PDF), None);
        state.abort("a", Some(new));
        state.abort("b", Some(old));
        assert_eq!(state.append("b", new, PDF.len(), 0, PDF), Some(PDF.len()));
        assert_eq!(state.read(old, 0), None);
        assert_eq!(state.read(new, usize::MAX), None);
        assert_eq!(state.info(), Some((new, PDF.len(), false)));
        let id = state.begin("a", true).unwrap();
        let mut block = vec![0; CHUNK];
        block[..PDF.len()].copy_from_slice(PDF);
        assert_eq!(state.append("a", id, LIMIT + 1, 0, &block), None);
        assert_eq!(state.append("a", id, LIMIT, 0, PDF), None);
        assert_eq!(state.append("a", id, LIMIT, 0, &[0; CHUNK + 1]), None);
        for offset in (0..LIMIT).step_by(CHUNK) {
            assert_eq!(state.read(new, 0), Some(PDF));
            if offset == LIMIT - CHUNK {
                block[CHUNK - 6..].copy_from_slice(b"%%EOF\n");
            }
            assert_eq!(
                state.append("a", id, LIMIT, offset, &block),
                Some(offset + CHUNK)
            );
        }
        assert_eq!(state.read(new, 0), None);
        assert_eq!(state.read(id, LIMIT - CHUNK), Some(block.as_slice()));
        assert_eq!(state.read(id, 1), None);
    }
}
