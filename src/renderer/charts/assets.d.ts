declare module '*.ttf' {
  const src: string;
  export default src;
}

declare module '*.ttf?url' {
  const src: string;
  export default src;
}

declare module '*.css' {
  const content: string;
  export default content;
}
