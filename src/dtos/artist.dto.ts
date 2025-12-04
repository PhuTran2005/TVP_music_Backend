export interface UpdateArtistDTO {
  bio?: string;
  genres?: string[]; // ["Pop", "Ballad"]
  socialLinks?: string[]; // ["facebook.com/...", "instagram.com/..."]
}

export interface ArtistFilterDTO {
  page: number;
  limit: number;
  keyword?: string;
  genres?: string; // Mảng ID
}
