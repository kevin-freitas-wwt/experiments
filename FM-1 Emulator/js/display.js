( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const W = 240;

    FM1.createDisplay = function( canvas ) {
        const ctx = canvas.getContext( '2d' );
        const img = ctx.createImageData( W, W );
        return {
            clear: function() {
                ctx.fillStyle = '#000';
                ctx.fillRect( 0, 0, W, W );
            },
            putRgb565: function( buf ) {
                const d = img.data;
                for ( let i = 0; i < W * W; i++ ) {
                    const p = buf[ i ];
                    d[ i * 4 ] = ( ( p >> 11 ) & 31 ) * 255 / 31;
                    d[ i * 4 + 1 ] = ( ( p >> 5 ) & 63 ) * 255 / 63;
                    d[ i * 4 + 2 ] = ( p & 31 ) * 255 / 31;
                    d[ i * 4 + 3 ] = 255;
                }
                ctx.putImageData( img, 0, 0 );
            }
        };
    };
} )();
