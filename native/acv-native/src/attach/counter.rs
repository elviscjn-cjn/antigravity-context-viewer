use std::time::{Duration, Instant};

pub const MAX_CHARS: u64 = 100_000_000;

pub struct Counter {
    pub chars: u64,
    pub bytes: u64,
    pub cjk: u64,
    pub deadline: Instant,
}

#[derive(Debug, Clone, Copy)]
pub struct CountResult {
    pub chars: u64,
    pub bytes: u64,
    pub low: u64,
    pub high: u64,
}

impl Counter {
    pub fn new() -> Self {
        Self {
            chars: 0,
            bytes: 0,
            cjk: 0,
            deadline: Instant::now() + Duration::from_secs(45),
        }
    }

    pub fn add(&mut self, text: &str) -> Result<(), &'static str> {
        let mut ch_cnt: u64 = 0;
        let mut cjk_cnt: u64 = 0;
        for c in text.chars() {
            ch_cnt += 1;
            let code = c as u32;
            if (0x2E80..=0x9FFF).contains(&code) || (0xF900..=0xFAFF).contains(&code) {
                cjk_cnt += 1;
            }
        }
        self.chars = self.chars.saturating_add(ch_cnt);
        self.bytes = self.bytes.saturating_add(text.len() as u64);
        self.cjk = self.cjk.saturating_add(cjk_cnt);
        if self.chars > MAX_CHARS || Instant::now() > self.deadline {
            return Err("达到本地扫描资源限制，统计不完整");
        }
        Ok(())
    }

    pub fn result(&self) -> CountResult {
        let non_cjk = self.chars.saturating_sub(self.cjk) as f64;
        let mid = non_cjk / 4.0 + (self.cjk as f64) * 1.2;
        let low = (mid * 0.7).ceil().max(0.0) as u64;
        let high = (mid * 1.6)
            .max((self.bytes as f64) / 2.0)
            .ceil()
            .max(0.0) as u64;
        CountResult {
            chars: self.chars,
            bytes: self.bytes,
            low,
            high,
        }
    }
}
