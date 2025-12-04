export interface CreateAlbumDTO {
  title: string;
  description?: string;
  releaseDate?: string; // Dạng ISO Date string
  type?: "album" | "single" | "ep";
  genres?: string[];
  // Admin có thể tạo hộ Artist
  artistId?: string;
}

export interface UpdateAlbumDTO {
  title?: string;
  description?: string;
  releaseDate?: string;
  type?: "album" | "single" | "ep";
  genres?: string[];
  isPublic?: string; // 'true' | 'false'
}

export interface AlbumFilterDTO {
  page: number;
  limit: number;
  keyword?: string;
  artistId?: string;
  year?: number;
}
