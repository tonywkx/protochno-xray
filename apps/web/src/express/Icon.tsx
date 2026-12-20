const paths = {
  plus: 'M12 5v14M5 12h14',
  right: 'm9 5 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  check: 'm4 12 5 5L20 6',
  file: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h6',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  image: 'M3 3h18v18H3z M3 17l5-5 4 4 4-5 5 6 M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  box: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10',
  upload: 'M4 15v5h16v-5M12 3v13M6 9l6-6 6 6',
  download: 'M4 15v5h16v-5M12 3v13M6 10l6 6 6-6',
  room: 'M3 21V3h18v18h-8M3 21h4M3 11h5m5 0h8M14 3v8',
  manifold: 'M3 9h18v6H3zM6 5v4m6-4v4m6-4v4M6 15v5m6-5v5m6-5v5',
  radiator: 'M4 5h16v14H4z M8 5v14m4-14v14m4-14v14M2 9h2m16 6h2',
  circuit:
    'M3 21V5q0-2 2-2h14q2 0 2 2v12q0 2-2 2H9a2 2 0 0 1 0-4h6a2 2 0 0 0 0-4H9a2 2 0 0 1 0-4h8',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function PipeDrawing() {
  return (
    <svg
      className="pipe-drawing"
      viewBox="0 0 270 184"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden
    >
      <g transform="translate(43 37) skewY(-16)">
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i} transform={'translate(' + String(i * 36) + ' 0)'}>
            <path d="M-5 48v98m10 0V48" fill="#ffead5" />
            <path d="M-8 58H8v13l-3 3H-5l-3-3zM-8 78H8v7H-8zM-8 128H8v6H-8z" fill="#ffd9bc" />
          </g>
        ))}
        <path d="M-18 25h180c18 0 18 34 0 34H-18z" fill="#ffbf90" />
        <path d="M-22 26v32h-10V26zM-15 25v34h-8V25z" fill="#fff1df" />
        <path d="M-12 33h176M-12 51h176" opacity=".58" />
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i} transform={'translate(' + String(i * 36) + ' 0)'}>
            <path d="M-8 25V15H8v10M-5 15V6H5v9" fill="#ffead5" />
            <path d="M-12 7V-7h24V7z" fill={i < 2 ? '#d55227' : '#426479'} />
            <path d="M-8-4v8m5-8v8m5-8v8m5-8v8" stroke="#fff" opacity=".6" />
          </g>
        ))}
      </g>
    </svg>
  );
}
