export const size = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes >= 1e3 ? `${(bytes / 1e3).toFixed(1)} KB` : `${bytes} bytes`)
export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`
