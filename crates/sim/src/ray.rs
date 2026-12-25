//! Raggi contro la mappa e contro i nemici.

use crate::*;

/// Distanza del primo muro lungo il raggio, al massimo `max`.
pub fn map(m: &Map, o: [f32; 3], d: [f32; 3], max: f32) -> f32 {
    let inv = [1.0 / d[0], 1.0 / d[1], 1.0 / d[2]];
    let mut best = max;
    for b in &m.boxes[..m.n_boxes as usize] {
        if b.flags & BULLET == 0 {
            continue;
        }
        let (ax, bx) = ((b.x1 - o[0]) * inv[0], (b.x2 - o[0]) * inv[0]);
        let (ay, by) = ((b.y1 - o[1]) * inv[1], (b.y2 - o[1]) * inv[1]);
        let (az, bz) = ((b.z1 - o[2]) * inv[2], (b.z2 - o[2]) * inv[2]);
        let near = ax.min(bx).max(ay.min(by)).max(az.min(bz));
        let far = ax.max(bx).min(ay.max(by)).min(az.max(bz));
        if near <= far && far > 0.0 && near < best {
            best = near.max(0.0);
        }
    }
    // Il tetto: ogni navata sta sotto due piani inclinati, e si esce dal primo che si incontra.
    for n in &m.roof {
        if n.slope <= 0.0 || o[1].max(o[1] + d[1] * best) <= n.eave {
            continue;
        }
        for (slope, z0) in [(n.slope, n.z1), (-n.slope, n.z2)] {
            let rise = d[1] - slope * d[2];
            let t = (n.eave + slope * (o[2] - z0) - o[1]) / rise;
            let z = o[2] + d[2] * t;
            if rise > 1e-6 && t > 0.0 && t < best && z >= n.z1 && z <= n.z2 {
                best = t;
            }
        }
    }
    best
}

/// C'è un muro entro `max`? Come `map`, ma si ferma al primo: costa molto meno se la vista è chiusa.
pub fn blocked(m: &Map, o: [f32; 3], d: [f32; 3], max: f32) -> bool {
    let inv = [1.0 / d[0], 1.0 / d[1], 1.0 / d[2]];
    m.boxes[..m.n_boxes as usize].iter().any(|b| {
        let (ax, bx) = ((b.x1 - o[0]) * inv[0], (b.x2 - o[0]) * inv[0]);
        let (az, bz) = ((b.z1 - o[2]) * inv[2], (b.z2 - o[2]) * inv[2]);
        let near = ax.min(bx).max(az.min(bz)).max(0.0);
        let far = ax.max(bx).min(az.max(bz)).min(max);
        if near > far || b.flags & BULLET == 0 {
            return false;
        }
        let (ay, by) = ((b.y1 - o[1]) * inv[1], (b.y2 - o[1]) * inv[1]);
        near.max(ay.min(by)) < far.min(ay.max(by))
    })
}

/// Passaggio libero tra due punti per un corpo di raggio `r`, guardando solo la pianta.
pub fn clear(m: &Map, ax: f32, az: f32, bx: f32, bz: f32, y: f32, r: f32) -> bool {
    let (dx, dz) = (bx - ax, bz - az);
    let (ix, iz) = (1.0 / dx, 1.0 / dz);
    !m.boxes[..m.n_move as usize].iter().any(|b| {
        if b.flags & MOVE == 0 || b.y1 > y + 1.5 || b.y2 < y + 0.3 {
            return false;
        }
        let (x1, x2) = ((b.x1 - r - ax) * ix, (b.x2 + r - ax) * ix);
        let (z1, z2) = ((b.z1 - r - az) * iz, (b.z2 + r - az) * iz);
        let near = x1.min(x2).max(z1.min(z2));
        let far = x1.max(x2).min(z1.max(z2));
        near <= far && far > 0.0 && near < 1.0
    })
}

pub const HEAD_Y: f32 = 1.6;

/// Primo punto colpito di un nemico della vista: distanza e se è la testa.
pub fn enemy(v: &View, e: usize, o: [f32; 3], d: [f32; 3]) -> Option<(f32, bool)> {
    if v.state[e] == st::FREE {
        return None;
    }
    let (head_y, head_r, head_fwd, body_r, body_h, body_fwd): (f32, f32, f32, f32, f32, f32) = match v.kind[e] {
        kind::FOLATA => (1.42, 0.21, 0.26, 0.29, 1.34, 0.09),
        kind::ZAMPOGNARO => (1.90, 0.25, if v.state[e] == st::CHANT { -0.04 } else { 0.05 }, 0.42, 1.76, 0.0),
        _ => (1.62, 0.22, 0.15, 0.33, 1.50, 0.04),
    };
    let (y_bot, y_top, head_y_eff, head_fwd) = if v.state[e] == st::CLIMB {
        (v.y[e] + 0.30, v.y[e] + body_h + 0.28, v.y[e] + head_y + 0.22, head_fwd + 0.16)
    } else if v.state[e] == st::LUNGE {
        (v.y[e] + 0.15, v.y[e] + body_h + 0.18, v.y[e] + head_y + 0.15, head_fwd.max(0.32))
    } else {
        (v.y[e], v.y[e] + body_h, v.y[e] + head_y, head_fwd)
    };
    let (ex, ez) = (v.x[e] - o[0], v.z[e] - o[2]);
    let (s, c) = v.yaw[e].sin_cos();
    let (hx, hy, hz) = (ex - s * head_fwd, head_y_eff - o[1], ez - c * head_fwd);
    let t = hx * d[0] + hy * d[1] + hz * d[2];
    let miss = hx * hx + hy * hy + hz * hz - t * t;
    let disc = head_r * head_r - miss;
    let head = (disc > 0.0).then(|| {
        let half = disc.sqrt();
        (t + half > 0.0).then(|| (t - half).max(0.0))
    }).flatten();

    // Cilindro esatto spostato sul busto: con i tiri molto inclinati o orizzontali conta dove si entra.
    let (bx, bz) = (ex - s * body_fwd, ez - c * body_fwd);
    let flat = (d[0] * d[0] + d[2] * d[2]).max(1e-6);
    let tc = (bx * d[0] + bz * d[2]) / flat;
    let off = (bx - d[0] * tc).powi(2) + (bz - d[2] * tc).powi(2);
    let body = (off < body_r * body_r).then(|| {
        let half = ((body_r * body_r - off) / flat).sqrt();
        let (mut near, mut far) = (tc - half, tc + half);
        if d[1].abs() < 1e-6 {
            if o[1] < y_bot || o[1] > y_top {
                return None;
            }
        } else {
            let (low, high) = ((y_bot - o[1]) / d[1], (y_top - o[1]) / d[1]);
            near = near.max(low.min(high));
            far = far.min(low.max(high));
        }
        (near <= far && far > 0.0).then(|| near.max(0.0))
    }).flatten();
    match (head, body) {
        (Some(h), Some(b)) if h <= b + 0.22 => Some((h, true)),
        (_, Some(b)) => Some((b, false)),
        (Some(h), None) => Some((h, true)),
        _ => None,
    }
}

/// Primo punto colpito di un giocatore in Deathmatch: distanza e se è la testa.
/// Quando il bersaglio è accovacciato (`v.crouch[k] = 1`), busto e testa si abbassano in modo coerente con occhi a 1,05 m e skin 3D.
pub fn player(v: &PlayerView, k: usize, o: [f32; 3], d: [f32; 3]) -> Option<(f32, bool)> {
    if v.alive[k] != life::UP {
        return None;
    }
    let cr = v.crouch[k].clamp(0.0, 1.0);
    let (y_bot, y_top, head_y, head_r, body_r) = (
        v.y[k],
        v.y[k] + 1.50 - 0.54 * cr,
        v.y[k] + 1.62 - 0.56 * cr,
        0.21f32,
        0.32f32 + 0.01 * cr,
    );
    let (px, pz) = (v.x[k] - o[0], v.z[k] - o[2]);
    let hy = head_y - o[1];
    let t = px * d[0] + hy * d[1] + pz * d[2];
    let miss = px * px + hy * hy + pz * pz - t * t;
    let disc = head_r * head_r - miss;
    let head = (disc > 0.0).then(|| {
        let half = disc.sqrt();
        (t + half > 0.0).then(|| (t - half).max(0.0))
    }).flatten();

    let flat = (d[0] * d[0] + d[2] * d[2]).max(1e-6);
    let tc = (px * d[0] + pz * d[2]) / flat;
    let off = (px - d[0] * tc).powi(2) + (pz - d[2] * tc).powi(2);
    let body = (off < body_r * body_r).then(|| {
        let half = ((body_r * body_r - off) / flat).sqrt();
        let (mut near, mut far) = (tc - half, tc + half);
        if d[1].abs() < 1e-6 {
            if o[1] < y_bot || o[1] > y_top {
                return None;
            }
        } else {
            let (low, high) = ((y_bot - o[1]) / d[1], (y_top - o[1]) / d[1]);
            near = near.max(low.min(high));
            far = far.min(low.max(high));
        }
        (near <= far && far > 0.0).then(|| near.max(0.0))
    }).flatten();
    match (head, body) {
        (Some(h), Some(b)) if h <= b + 0.20 => Some((h, true)),
        (_, Some(b)) => Some((b, false)),
        (Some(h), None) => Some((h, true)),
        _ => None,
    }
}
