import Genre from "../models/Genre";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug } from "../utils/slug";

class GenreService {
  // 1. LẤY TẤT CẢ (Cho trang Browse)
  async getAllGenres() {
    return await Genre.find().sort({ name: 1 }); // A-Z
  }

  // 2. TẠO MỚI (Admin)
  async createGenre(data: any, file?: Express.Multer.File) {
    const { name, description } = data;

    // Check trùng
    if (await Genre.findOne({ name })) {
      throw new ApiError(httpStatus.BAD_REQUEST, "Thể loại này đã tồn tại");
    }

    const slug = await generateSafeSlug(Genre, name);

    return await Genre.create({
      name,
      slug,
      description,
      image: file ? file.path : undefined,
    });
  }

  // 3. CẬP NHẬT (Admin)
  async updateGenre(id: string, data: any, file?: Express.Multer.File) {
    const genre = await Genre.findById(id);
    if (!genre) throw new ApiError(404, "Genre not found");

    if (data.name) {
      genre.name = data.name;
      // Có thể update slug hoặc không (tùy business)
    }
    if (data.description) genre.description = data.description;
    if (file) genre.image = file.path;

    await genre.save();
    return genre;
  }

  // 4. XÓA (Admin)
  async deleteGenre(id: string) {
    // Lưu ý: Cần cân nhắc việc xóa genre đang được gắn vào bài hát
    // (Có thể chặn xóa nếu đang có bài hát dùng genre này)
    await Genre.findByIdAndDelete(id);
    return true;
  }
}

export default new GenreService();
