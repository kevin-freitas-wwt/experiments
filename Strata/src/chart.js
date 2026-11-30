import { densityAt, toGalactic, fromGalactic } from './galaxy.js';
import { CELL } from './space.js';

// A star chart drawn on a canvas over the view. Two scales, cycled by one key: the whole galaxy face-on (the same
// density the sky and the systems are drawn from, with home, you, and every system you have landed in), and the
// neighbourhood top-down in system cells (a dot for each system that exists, ringed and named once you have landed).
const GALAXY_VIEW = 1.15, LOCAL_CELLS = 9, RES = 140;

export class Chart {
    constructor( canvas ) {
        this.canvas = canvas; this.ctx = canvas.getContext( '2d' );
        this.mode = 0; // 0 hidden, 1 galaxy, 2 neighbourhood
        this.image = null; this.imageSeed = null;
    }

    cycle() {
        this.mode = ( this.mode + 1 ) % 3;
        this.canvas.classList.toggle( 'on', this.mode > 0 );
        return this.mode;
    }

    // The disc as a small image, built once per seed: density along the galactic plane, warm in the bulge and cool in the arms.
    galaxy( seed ) {
        if ( this.image && this.imageSeed === seed ) return this.image;
        const c = document.createElement( 'canvas' ); c.width = c.height = RES;
        const g = c.getContext( '2d' ), img = g.createImageData( RES, RES );
        for ( let py = 0; py < RES; py++ ) for ( let px = 0; px < RES; px++ ) {
            const gx = ( px / ( RES - 1 ) * 2 - 1 ) * GALAXY_VIEW, gz = ( py / ( RES - 1 ) * 2 - 1 ) * GALAXY_VIEW;
            const [ x, y, z ] = fromGalactic( gx, 0, gz );
            const d = densityAt( x, y, z, seed ), v = 1 - Math.exp( -d * 0.9 ), o = ( py * RES + px ) * 4;
            img.data[ o ] = 90 + 165 * v * Math.min( 1, d * 0.5 ); img.data[ o + 1 ] = 110 + 130 * v; img.data[ o + 2 ] = 170 + 80 * v; img.data[ o + 3 ] = Math.min( 255, 255 * Math.pow( v, 0.8 ) );
        }
        g.putImageData( img, 0, 0 );
        this.image = c; this.imageSeed = seed;
        return c;
    }

    // abs: the camera in the galaxy frame (world + the space's offset); visited: [ { key: 'i,j,k', name } ].
    draw( { space, seed, abs, camera, yaw, visited } ) {
        if ( ! this.mode ) return;
        const cv = this.canvas, size = Math.max( 240, Math.min( innerWidth, innerHeight ) * 0.8 ), dpr = Math.min( 2, devicePixelRatio || 1 );
        if ( cv.width !== Math.round( size * dpr ) ) { cv.width = cv.height = Math.round( size * dpr ); cv.style.width = cv.style.height = `${size}px`; }
        const g = this.ctx, S = cv.width, mid = S / 2;
        g.setTransform( 1, 0, 0, 1, 0, 0 ); g.clearRect( 0, 0, S, S );
        g.fillStyle = 'rgba(8, 12, 26, 0.9)'; g.fillRect( 0, 0, S, S );
        g.strokeStyle = 'rgba(210, 220, 255, 0.25)'; g.lineWidth = 1; g.strokeRect( 0.5, 0.5, S - 1, S - 1 );
        const font = ( px ) => `${Math.round( px * dpr )}px ui-monospace, Menlo, monospace`;
        const homeC = space.cellCenter( 0, 0, 0 ), sysName = new Map( visited.map( ( v ) => [ v.key, v.name ] ) );
        let plotted = 0;
        if ( this.mode === 1 ) {
            // Whole galaxy: gx, gz in units of G, the view centred on the galactic centre.
            const to = ( gx, gz ) => [ mid + gx / GALAXY_VIEW * mid, mid + gz / GALAXY_VIEW * mid ];
            g.imageSmoothingEnabled = true;
            g.drawImage( this.galaxy( seed ), 0, 0, S, S );
            const place = ( p ) => { const [ gx, , gz ] = toGalactic( p.x, p.y, p.z ); return to( gx, gz ); };
            g.font = font( 11 );
            const dot = ( [ x, y ], r, col, label ) => { g.fillStyle = col; g.beginPath(); g.arc( x, y, r * dpr, 0, 7 ); g.fill(); if ( label ) { g.fillStyle = col; g.fillText( label, x + 8 * dpr, y + 4 * dpr ); } };
            dot( to( 0, 0 ), 3, 'rgba(255, 220, 160, 0.9)', 'core' );
            for ( const v of visited ) { const [ i, j, k ] = v.key.split( ',' ).map( Number ); plotted++; dot( place( space.cellCenter( i, j, k ).clone().add( space.offset ) ), 2.5, '#ff7a4a' ); }
            dot( place( homeC.clone().add( space.offset ) ), 4, '#ffd36a', 'home' );
            dot( place( abs ), 3.5, '#7ee0ff', 'you' );
            this.legend( g, S, dpr, 'THE GALAXY', `${plotted} system${plotted === 1 ? '' : 's'} visited · the bar and two arms; the home world sits partway out an arm` );
        } else {
            // The neighbourhood: top-down in the home ground's plane, one dot per system within nine cells.
            const half = LOCAL_CELLS * CELL, px = ( x ) => mid + ( x - camera.x ) / half * mid * 0.95, pz = ( z ) => mid + ( z - camera.z ) / half * mid * 0.95;
            g.strokeStyle = 'rgba(210, 220, 255, 0.08)';
            for ( let n = -LOCAL_CELLS; n <= LOCAL_CELLS; n++ ) { const o = mid + n / LOCAL_CELLS * mid * 0.95; g.beginPath(); g.moveTo( o, 0 ); g.lineTo( o, S ); g.moveTo( 0, o ); g.lineTo( S, o ); g.stroke(); }
            const ci = Math.floor( abs.x / CELL ), cj = Math.round( abs.y / CELL ), ck = Math.floor( abs.z / CELL );
            g.font = font( 11 );
            let count = 0;
            for ( let i = ci - LOCAL_CELLS; i <= ci + LOCAL_CELLS; i++ ) for ( let k = ck - LOCAL_CELLS; k <= ck + LOCAL_CELLS; k++ ) for ( let j = cj - 1; j <= cj + 1; j++ ) {
                if ( ! space.hasSystem( i, j, k ) ) continue;
                const c = space.cellCenter( i, j, k ), x = px( c.x ), y = pz( c.z );
                if ( x < 0 || y < 0 || x > S || y > S ) continue;
                count++;
                const name = sysName.get( `${i},${j},${k}` ), home = i === 0 && j === 0 && k === 0;
                g.fillStyle = home ? '#ffd36a' : name ? '#ff7a4a' : 'rgba(225, 235, 255, 0.75)';
                g.beginPath(); g.arc( x, y, ( home || name ? 4 : 2.2 ) * dpr, 0, 7 ); g.fill();
                if ( name || home ) { g.strokeStyle = g.fillStyle; g.beginPath(); g.arc( x, y, 8 * dpr, 0, 7 ); g.stroke(); g.fillText( home ? 'home' : name, x + 11 * dpr, y + 4 * dpr ); }
            }
            // You, with the way you face.
            const ux = px( camera.x ), uy = pz( camera.z ), fx = -Math.sin( yaw ), fz = -Math.cos( yaw );
            g.fillStyle = '#7ee0ff'; g.beginPath(); g.moveTo( ux + fx * 10 * dpr, uy + fz * 10 * dpr ); g.lineTo( ux - fz * 5 * dpr - fx * 5 * dpr, uy + fx * 5 * dpr - fz * 5 * dpr ); g.lineTo( ux + fz * 5 * dpr - fx * 5 * dpr, uy - fx * 5 * dpr - fz * 5 * dpr ); g.fill();
            this.legend( g, S, dpr, 'NEIGHBOURHOOD', `${count} system${count === 1 ? '' : 's'} within ${LOCAL_CELLS} cells (a cell is ${CELL / 1e6} million km); the arrow is you` );
        }
    }

    legend( g, S, dpr, title, text ) {
        g.fillStyle = 'rgba(235, 240, 255, 0.95)'; g.font = `${Math.round( 13 * dpr )}px ui-monospace, Menlo, monospace`; g.fillText( title, 16 * dpr, 26 * dpr );
        g.fillStyle = 'rgba(190, 200, 230, 0.8)'; g.font = `${Math.round( 11 * dpr )}px ui-monospace, Menlo, monospace`; g.fillText( text, 16 * dpr, S - 16 * dpr );
        g.fillText( 'press the chart key again to change scale or close', 16 * dpr, S - 32 * dpr );
    }
}
