//! Navigazione: una griglia e, per ogni giocatore, la distanza a piedi da ogni cella.

use crate::*;

pub const GW: usize = 160;
pub const GH: usize = 84;
const N: usize = GW * GH;
const CELL: f32 = 0.4;
const ORIGIN: f32 = -1.0;
const BODY: f32 = 0.27;
pub const FAR: u16 = u16::MAX;
const NIL: u16 = u16::MAX;
const BUCKETS: usize = 16;
/// Le celle accanto ai muri costano di più: il branco non striscia sugli spigoli.
const NEAR_WALL: u16 = 4;
const STEPS: [(i32, u16); 8] = [
    (1, 5), (-1, 5), (GW as i32, 5), (-(GW as i32), 5),
    (GW as i32 + 1, 7), (GW as i32 - 1, 7), (1 - GW as i32, 7), (-1 - GW as i32, 7),
];

#[repr(C)]
pub struct Nav {
    pub blocked: [u8; N],
    penalty: [u8; N],
    pub field: [[u16; N]; MAX_PLAYERS],
    pub goal: [u32; MAX_PLAYERS],
    head: [u16; BUCKETS],
    next: [u16; N],
    prev: [u16; N],
}

pub fn cell(x: f32, z: f32) -> usize {
    let cx = (((x - ORIGIN) / CELL) as i32).clamp(1, GW as i32 - 2) as usize;
    let cz = (((z - ORIGIN) / CELL) as i32).clamp(1, GH as i32 - 2) as usize;
    cz * GW + cx
}

fn center(c: usize) -> (f32, f32) {
    (((c % GW) as f32 + 0.5) * CELL + ORIGIN, ((c / GW) as f32 + 0.5) * CELL + ORIGIN)
}

impl Nav {
    pub fn build(&mut self, map: &Map) {
        for c in 0..N {
            let (x, z) = center(c);
            let edge = c % GW == 0 || c % GW == GW - 1 || c / GW == 0 || c / GW == GH - 1;
            let hit = map.boxes[..map.n_move as usize].iter().any(|b| {
                let (dx, dz) = (x - x.clamp(b.x1, b.x2), z - z.clamp(b.z1, b.z2));
                b.y1 < 1.5 && dx * dx + dz * dz < BODY * BODY
            });
            self.blocked[c] = (edge || hit) as u8;
        }
        for c in 0..N {
            let near = self.blocked[c] == 0 && STEPS.iter().any(|(s, _)| self.blocked[(c as i32 + s) as usize] != 0);
            self.penalty[c] = if near { NEAR_WALL as u8 } else { 0 };
        }
        self.goal = [u32::MAX; MAX_PLAYERS];
        for f in &mut self.field {
            f.fill(FAR);
        }
    }

    /// Cella libera più vicina, per chi sta rasente a un muro.
    fn free(&self, c: usize) -> usize {
        if self.blocked[c] == 0 {
            return c;
        }
        STEPS.iter().map(|(s, _)| (c as i32 + s) as usize).find(|n| self.blocked[*n] == 0).unwrap_or(c)
    }

    fn link(&mut self, c: usize, d: u16) {
        let b = d as usize % BUCKETS;
        let h = self.head[b];
        self.next[c] = h;
        self.prev[c] = NIL;
        if h != NIL {
            self.prev[h as usize] = c as u16;
        }
        self.head[b] = c as u16;
    }

    fn unlink(&mut self, c: usize, d: u16) {
        let (p, n) = (self.prev[c], self.next[c]);
        if p == NIL {
            self.head[d as usize % BUCKETS] = n;
        } else {
            self.next[p as usize] = n;
        }
        if n != NIL {
            self.prev[n as usize] = p;
        }
    }

    /// Distanze da un giocatore a tutte le celle raggiungibili (Dijkstra a secchi: nessuna allocazione).
    pub fn flood(&mut self, player: usize, x: f32, z: f32) {
        let start = self.free(cell(x, z));
        self.goal[player] = cell(x, z) as u32;
        self.field[player].fill(FAR);
        self.head = [NIL; BUCKETS];
        self.field[player][start] = 0;
        self.link(start, 0);
        let (mut d, mut left) = (0u16, 1u32);
        while left > 0 {
            let c = self.head[d as usize % BUCKETS];
            if c == NIL {
                d += 1;
                continue;
            }
            let c = c as usize;
            self.unlink(c, d);
            left -= 1;
            for (s, cost) in STEPS {
                let n = (c as i32 + s) as usize;
                if self.blocked[n] != 0 || (cost == 7 && self.cuts_corner(c, s)) {
                    continue;
                }
                let nd = d + cost + self.penalty[n] as u16;
                let old = self.field[player][n];
                if nd < old {
                    if old == FAR {
                        left += 1;
                    } else {
                        self.unlink(n, old);
                    }
                    self.field[player][n] = nd;
                    self.link(n, nd);
                }
            }
        }
    }

    fn cuts_corner(&self, c: usize, s: i32) -> bool {
        let dx = if (s + GW as i32 + 1) % GW as i32 == 2 { 1 } else { -1 };
        self.blocked[(c as i32 + dx) as usize] != 0 || self.blocked[(c as i32 + s - dx) as usize] != 0
    }

    pub fn cost(&self, player: usize, x: f32, z: f32) -> u16 {
        self.field[player][self.free(cell(x, z))]
    }

    /// Direzione verso il giocatore, dalla cella vicina più conveniente.
    pub fn dir(&self, player: usize, x: f32, z: f32) -> (f32, f32) {
        let c = self.free(cell(x, z));
        let f = &self.field[player];
        let mut best = (f[c], c);
        for (s, cost) in STEPS {
            let n = (c as i32 + s) as usize;
            if f[n] < best.0 && !(cost == 7 && self.cuts_corner(c, s)) {
                best = (f[n], n);
            }
        }
        let (tx, tz) = center(best.1);
        let (dx, dz) = (tx - x, tz - z);
        let l = (dx * dx + dz * dz).sqrt();
        if l < 1e-3 { (0.0, 0.0) } else { (dx / l, dz / l) }
    }

    /// Usa il campo del giocatore 0: va bene solo prima di una partita, per le prove.
    pub fn reachable(&mut self, from: [f32; 2], to: [f32; 2]) -> bool {
        self.flood(0, from[0], from[1]);
        self.goal[0] = u32::MAX;
        self.blocked[cell(to[0], to[1])] == 0 && self.field[0][cell(to[0], to[1])] != FAR
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn following_the_field_reaches_the_player() {
        let mut w = crate::tests::test_world();
        w.nav.flood(0, 11.0, 18.5);
        let (mut x, mut z) = (18.5f32, 11.0f32);
        for _ in 0..400 {
            let (dx, dz) = w.nav.dir(0, x, z);
            x += dx * 0.08;
            z += dz * 0.08;
        }
        assert!((x - 11.0).hypot(z - 18.5) < 0.7, "arrivato a {x}, {z}");
    }

    #[test]
    fn nothing_leaks_outside() {
        let mut w = crate::tests::test_world();
        w.nav.flood(0, 15.0, 15.0);
        assert_eq!(w.nav.cost(0, 15.0, 7.0), FAR);
        assert_ne!(w.nav.cost(0, 18.0, 18.0), FAR);
    }
}
