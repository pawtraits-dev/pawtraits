/** Compound designs admin: picture card types shared by the pickers and the routes. Client-safe (no server imports). */
export interface PictureCard { id: string; title: string; breed: string | null; isPublic: boolean; createdAt: string; thumbUrl: string; pets: number }
export interface BackgroundCard { publicId: string; width: number; height: number; createdAt: string; thumbUrl: string }
export type Show = 'hidden' | 'shown' | 'all';
export type Added = 'any' | '7' | '30';
export type Animal = '' | 'dog' | 'cat';
