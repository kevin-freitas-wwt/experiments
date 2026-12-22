// Connect only neighboring samples that plausibly belong to the same surface.
export function triangulate(xyz, width, height, limit) {
  const faces = [];
  function triangle(a,b,c) {
    const d = xyz[a*3+2], e = xyz[b*3+2], f = xyz[c*3+2];
    if (Math.max(d,e,f)-Math.min(d,e,f) <= limit) faces.push(a,b,c);
  }
  for (let y=1;y<height;y++) for(let x=1;x<width;x++) {
    const d = y*width+x, c=d-1, b=d-width, a=b-1;
    if (Math.abs(xyz[3*a+2]-xyz[3*d+2]) < Math.abs(xyz[3*b+2]-xyz[3*c+2])) {
      triangle(a,b,d); triangle(a,c,d);
    } else {
      triangle(a,b,c); triangle(b,c,d);
    }
  }
  return new Uint32Array(faces);
}

export function distance(a,b) {
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
}
