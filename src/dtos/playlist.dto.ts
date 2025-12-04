export interface CreatePlaylistDTO {
  name: string;
  description?: string;
  isPublic?: string; // 'true' | 'false'
}

export interface UpdatePlaylistDTO {
  name?: string;
  description?: string;
  isPublic?: string;
}

export interface AddTrackDTO {
  trackId: string;
}
