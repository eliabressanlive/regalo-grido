//! Navigazione: una griglia per piano e, per ogni giocatore, la distanza a piedi da ogni cella.
//! Una cella è `piano * PLAN + posizione`. I piani si toccano sulla scala e nel salto dal ballatoio.

use crate::*;

pub const GW: usize = 184;
pub const GH: usize = 100;
pub const PLAN: usize = GW * GH;
const N: usize = PLAN * 2;
/// Quanto pesa lasciarsi cadere di sotto.
const JUMP: u16 = 12;
const NOWHERE: u8 = 255;
const CELL: f32 = 0.4;
const ORIGIN: f32 = -5.0;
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
    /// Sulla scala il piano dipende da dove si è: 0 o 1. Altrove `NOWHERE`.
    stair: [u8; PLAN],
    /// Cella da cui si salta e cella in cui si arriva, o zero.
    jump: [u32; 2],
}

pub fn cell(x: f32, z: f32, floor: u32) -> usize {
    let cx = (((x - ORIGIN) / CELL) as i32).clamp(1, GW as i32 - 2) as usize;
    let cz = (((z - ORIGIN) / CELL) as i32).clamp(1, GH as i32 - 2) as usize;
    floor.min(1) as usize * PLAN + cz * GW + cx
}

fn center(c: usize) -> (f32, f32) {
    let c = c % PLAN;
    (((c % GW) as f32 + 0.5) * CELL + ORIGIN, ((c / GW) as f32 + 0.5) * CELL + ORIGIN)
}

impl Nav {
    pub fn build(&mut self, map: &Map) {
        for c in 0..PLAN {
            let (x, z) = center(c);
            let (a, b) = (site::floor_at(map, x, z, 0), site::floor_at(map, x, z, 1));
            self.stair[c] = if a == 1 { 1 } else if site::ground(map, x, z, 0) != 0.0 { 0 } else { NOWHERE };
            debug_assert!(self.stair[c] == NOWHERE || a == b);
        }
        self.jump = [0; 2];
        if map.jump[0] > 0.0 {
            self.jump = [cell(map.jump[0], map.jump[1], 1) as u32, cell(map.jump[2], map.jump[3], 0) as u32];
        }
        self.redo(map, 0, PLAN);
        self.redo(map, PLAN, N);
    }

    /// Un volume è comparso o sparito: rifà solo le celle intorno.
    pub fn patch(&mut self, map: &Map, b: &MBox) {
        let floor = (b.y1 >= FLOOR - 0.1) as u32;
        let (a, z) = (cell(b.x1 - 1.0, b.z1 - 1.0, floor), cell(b.x2 + 1.0, b.z2 + 1.0, floor));
        let width = z % GW - a % GW;
        for row in (a..=z - width).step_by(GW) {
            self.redo(map, row, row + width + 1);
        }
    }

    fn redo(&mut self, map: &Map, from: usize, to: usize) {
        for c in from..to {
            self.blocked[c] = self.is_blocked(map, c) as u8;
        }
        for c in from.saturating_sub(GW + 1)..(to + GW + 1).min(N) {
            let near = self.blocked[c] == 0 && STEPS.iter().any(|(s, _)| self.blocked[self.to(c, *s)] != 0);
            self.penalty[c] = if near { NEAR_WALL as u8 } else { 0 };
        }
        self.goal = [u32::MAX; MAX_PLAYERS];
    }

    fn is_blocked(&self, map: &Map, c: usize) -> bool {
        let (p, floor) = (c % PLAN, (c / PLAN) as u32);
        if p % GW == 0 || p % GW == GW - 1 || p / GW == 0 || p / GW == GH - 1 {
            return true;
        }
        let (x, z) = center(c);
        // Una cella della scala esiste su un piano solo; nel vuoto non si cammina.
        if site::floor_at(map, x, z, floor) != floor || (floor == 1 && site::zone_at(map, x, z, 1).is_none()) {
            return true;
        }
        let y = site::ground(map, x, z, floor);
        map.boxes[..map.n_move as usize].iter().any(|b| {
            let (dx, dz) = (x - x.clamp(b.x1, b.x2), z - z.clamp(b.z1, b.z2));
            b.flags & MOVE != 0 && b.y1 < y + 1.5 && b.y2 > y + 0.3 && dx * dx + dz * dz < BODY * BODY
        })
    }

    /// Cella vicina, passando di piano se è sulla scala.
    #[inline]
    fn to(&self, c: usize, s: i32) -> usize {
        let n = c as i32 + s;
        if n < 0 || n as usize >= N {
            return 0; // bordo: sempre bloccata
        }
        let p = n as usize % PLAN;
        match self.stair[p] {
            NOWHERE => n as usize,
            floor => floor as usize * PLAN + p,
        }
    }

    /// Cella libera più vicina, per chi sta rasente a un muro.
    fn free(&self, c: usize) -> usize {
        if self.blocked[c] == 0 {
            return c;
        }
        STEPS.iter().map(|(s, _)| self.to(c, *s)).find(|n| self.blocked[*n] == 0).unwrap_or(c)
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
    pub fn flood(&mut self, player: usize, x: f32, z: f32, floor: u32) {
        let start = self.free(cell(x, z, floor));
        self.goal[player] = cell(x, z, floor) as u32;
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
                let n = self.to(c, s);
                if self.blocked[n] == 0 && !(cost == 7 && self.cuts_corner(c, s)) {
                    left += self.relax(player, n, d + cost + self.penalty[n] as u16);
                }
            }
            // All'indietro: da dove si atterra si risale a dove si salta.
            if c as u32 == self.jump[1] && self.jump[0] != 0 && self.blocked[self.jump[0] as usize] == 0 {
                left += self.relax(player, self.jump[0] as usize, d + JUMP);
            }
        }
    }

    /// Accorcia la distanza di una cella; restituisce 1 se è nuova.
    fn relax(&mut self, player: usize, n: usize, nd: u16) -> u32 {
        let old = self.field[player][n];
        if nd >= old {
            return 0;
        }
        if old != FAR {
            self.unlink(n, old);
        }
        self.field[player][n] = nd;
        self.link(n, nd);
        (old == FAR) as u32
    }

    fn cuts_corner(&self, c: usize, s: i32) -> bool {
        let dx = if (s + GW as i32 + 1) % GW as i32 == 2 { 1 } else { -1 };
        self.blocked[self.to(c, dx)] != 0 || self.blocked[self.to(c, s - dx)] != 0
    }

    pub fn cost(&self, player: usize, x: f32, z: f32, floor: u32) -> u16 {
        self.field[player][self.free(cell(x, z, floor))]
    }

    /// Direzione verso il giocatore, dalla cella vicina più conveniente.
    pub fn dir(&self, player: usize, x: f32, z: f32, floor: u32) -> (f32, f32) {
        let c = self.free(cell(x, z, floor));
        let f = &self.field[player];
        let mut best = (f[c], c);
        for (s, cost) in STEPS {
            let n = self.to(c, s);
            if f[n] < best.0 && !(cost == 7 && self.cuts_corner(c, s)) {
                best = (f[n], n);
            }
        }
        // Chi sta per arrivare al salto punta già a dove atterra: sul bordo tra due celle non esita.
        let [from, land] = self.jump.map(|j| j as usize);
        if from != 0 && (c == from || best.1 == from) && f[from] == f[land].saturating_add(JUMP) {
            best.1 = land;
        }
        let (tx, tz) = center(best.1);
        let (dx, dz) = (tx - x, tz - z);
        let l = (dx * dx + dz * dz).sqrt();
        if l < 1e-3 { (0.0, 0.0) } else { (dx / l, dz / l) }
    }

    /// Usa il campo del giocatore 0: va bene solo prima di una partita, per le prove.
    pub fn reachable(&mut self, from: [f32; 2], to: [f32; 2], floor: u32) -> bool {
        // Dal ballatoio si salta giù, non su: qui il campo va percorso in avanti.
        let jump = std::mem::take(&mut self.jump);
        self.flood(0, from[0], from[1], 0);
        self.jump = jump;
        self.goal[0] = u32::MAX;
        let c = cell(to[0], to[1], floor);
        self.blocked[c] == 0 && self.field[0][c] != FAR
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn following_the_field_reaches_the_player() {
        let mut w = crate::tests::test_world();
        w.nav.flood(0, 11.0, 18.5, 0);
        let (mut x, mut z) = (18.5f32, 11.0f32);
        for _ in 0..400 {
            let (dx, dz) = w.nav.dir(0, x, z, 0);
            x += dx * 0.08;
            z += dz * 0.08;
        }
        assert!((x - 11.0).hypot(z - 18.5) < 0.7, "arrivato a {x}, {z}");
    }

    #[test]
    fn nothing_leaks_outside() {
        let mut w = crate::tests::test_world();
        w.nav.flood(0, 15.0, 15.0, 0);
        assert_eq!(w.nav.cost(0, 15.0, 7.0, 0), FAR);
        assert_ne!(w.nav.cost(0, 18.0, 18.0, 0), FAR);
    }
}
