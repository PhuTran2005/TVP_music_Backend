export interface CreateTrackDTO {
  title: string;
  genres?: string[];
  description?: string;
  albumId?: string;
  isPublic?: string; // nhận 'true'/'false' từ formData

  // Dành cho Admin: Nếu Admin upload hộ thì phải gửi kèm ID của nghệ sĩ đó
  artistId?: string;
}

export interface UpdateTrackDTO {
  title?: string;
  genres?: string[];
  description?: string;
  isPublic?: string; // 'true'/'false'
  albumId?: string; // Chuyển album
}

export interface TrackFilterDTO {
  page: number;
  limit: number;
  keyword?: string;
  genre?: string;
  artistId?: string;
}
