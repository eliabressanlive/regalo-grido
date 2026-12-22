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
    best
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
const HEAD_R: f32 = 0.17;
const BODY_R: f32 = 0.27;

/// Primo punto colpito di un nemico della vista: distanza e se è la testa.
pub fn enemy(v: &View, e: usize, o: [f32; 3], d: [f32; 3]) -> Option<(f32, bool)> {
    if v.state[e] == st::FREE {
        return None;
    }
    let (head_y, head_r, body_r, body_h) = match v.kind[e] {
        kind::FOLATA => (1.42, 0.16, 0.22, 1.28),
        kind::ZAMPOGNARO => (1.88, 0.20, 0.34, 1.72),
        _ => (HEAD_Y, HEAD_R, BODY_R, 1.46),
    };
    let (ex, ez) = (v.x[e] - o[0], v.z[e] - o[2]);
    let (s, c) = v.yaw[e].sin_cos();
    // Chi scavalca è chinato; gli altri camminano con la testa un po' avanti.
    let drop = if v.state[e] == st::CLIMB { 0.25 } else { 0.0 };
    let (hx, hy, hz) = (ex - s * 0.13, v.y[e] + head_y - drop - o[1], ez - c * 0.13);
    let t = hx * d[0] + hy * d[1] + hz * d[2];
    let miss = hx * hx + hy * hy + hz * hz - t * t;
    let head = (t > 0.0 && miss < head_r * head_r).then(|| t - (head_r * head_r - miss).sqrt());

    // Cilindro esatto: con i tiri molto inclinati conta dove si entra, non solo il centro.
    let flat = (d[0] * d[0] + d[2] * d[2]).max(1e-6);
    let tc = (ex * d[0] + ez * d[2]) / flat;
    let off = (ex - d[0] * tc).powi(2) + (ez - d[2] * tc).powi(2);
    let body = (off < body_r * body_r).then(|| {
        let half = ((body_r * body_r - off) / flat).sqrt();
        let (low, high) = ((v.y[e] - o[1]) / d[1], (v.y[e] + body_h - drop - o[1]) / d[1]);
        ((tc - half).max(low.min(high)), (tc + half).min(low.max(high)))
    });
    let body = body.filter(|(near, far)| near <= far && *far > 0.0).map(|(near, _)| near.max(0.0));
    match (head, body) {
        (Some(h), Some(b)) if h <= b => Some((h, true)),
        (_, Some(b)) => Some((b, false)),
        (Some(h), None) => Some((h, true)),
        _ => None,
    }
}
