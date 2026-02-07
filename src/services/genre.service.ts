import Genre from "../models/Genre";
import Track from "../models/Track";
import Album from "../models/Album";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug, generateUniqueSlug } from "../utils/slug";
import { deleteFileFromCloud } from "../utils/cloudinary";
import { Types } from "mongoose";
import {
  CreateGenreInput,
  GenreFilterInput,
  UpdateGenreInput,
} from "../validations/genre.validation";

class GenreService {
  /**
   * 1. CREATE GENRE
   */
  async createGenre(data: CreateGenreInput, file?: Express.Multer.File) {
    if (await Genre.exists({ name: data.name })) {
      if (file) await deleteFileFromCloud(file.path, "image");
      throw new ApiError(httpStatus.BAD_REQUEST, "Tên thể loại đã tồn tại");
    }

    // 🔥 Check Parent Genre (Nếu có truyền parentId)
    if (data.parentId) {
      const parentExists = await Genre.exists({ _id: data.parentId });
      if (!parentExists) {
        if (file) await deleteFileFromCloud(file.path, "image");
        throw new ApiError(httpStatus.BAD_REQUEST, "Genre cha không tồn tại");
      }
    }

    const slug = await generateUniqueSlug(Genre, data.name);
    const imageUrl = file ? file.path : "";

    try {
      const newGenre = await Genre.create({
        ...data, // Gộp name, description, color, gradient, priority, isTrending
        slug,
        image: imageUrl,
        isActive: true,
        // Init Counters
        trackCount: 0,
        albumCount: 0,
        artistCount: 0,
      });
      return newGenre;
    } catch (error) {
      if (imageUrl) await deleteFileFromCloud(imageUrl, "image");
      throw error;
    }
  }

  /**
   * 2. GET ALL (Advanced Filtering & Sorting)
   */
  async getAllGenres(query: GenreFilterInput) {
    const {
      page = 1,
      limit = 20,
      keyword,
      status,
      sort,
      parentId,
      isTrending,
    } = query;

    // 1. Build Filter Conditions
    const filter: any = {};

    if (keyword) filter.name = { $regex: keyword, $options: "i" };
    if (status === "active") filter.isActive = true;
    if (status === "inactive") filter.isActive = false;

    // Filter Trending
    if (isTrending) filter.isTrending = true;

    // Filter Hierarchy
    if (parentId === "root") {
      filter.parentId = null;
    } else if (parentId) {
      filter.parentId = new Types.ObjectId(parentId);
    }

    // 2. Logic Sort
    let sortOption: any = { priority: -1, trackCount: -1 }; // Default
    switch (sort) {
      case "popular":
        sortOption = { trackCount: -1 };
        break;
      case "newest":
        sortOption = { createdAt: -1 };
        break;
      case "oldest":
        sortOption = { createdAt: 1 };
        break;
      case "name":
        sortOption = { name: 1 };
        break;
      case "priority":
        sortOption = { priority: -1, trackCount: -1 };
        break;
    }

    // 3. Build Query Mongoose
    // Khởi tạo query với filter và populate
    const genresQuery = Genre.find(filter)
      .populate("parentId", "name slug") // Populate tên cha
      .sort(sortOption)
      .lean();

    // Áp dụng Pagination (nếu không lấy tất cả)
    if (limit !== "all") {
      const limitNumber = Number(limit);
      const skip = (Number(page) - 1) * limitNumber;
      genresQuery.skip(skip).limit(limitNumber);
    }

    // 4. Execute (Chạy song song đếm tổng và lấy data)
    const [genres, total] = await Promise.all([
      genresQuery.exec(), // Thực thi query đã build ở trên
      Genre.countDocuments(filter), // Đếm dựa trên cùng điều kiện filter
    ]);

    return {
      data: genres,
      meta: {
        totalItems: total,
        page: Number(page),
        pageSize: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * 3. UPDATE GENRE
   */
  async updateGenre(
    id: string,
    data: UpdateGenreInput,
    file?: Express.Multer.File
  ) {
    const genre = await Genre.findById(id);
    if (!genre) {
      if (file) await deleteFileFromCloud(file.path, "image");
      throw new ApiError(httpStatus.NOT_FOUND, "Không tìm thấy thể loại");
    }

    // Check Duplicate Name
    if (data.name && data.name !== genre.name) {
      const duplicate = await Genre.exists({
        name: data.name,
        _id: { $ne: id },
      });
      if (duplicate) {
        if (file) await deleteFileFromCloud(file.path, "image");
        throw new ApiError(httpStatus.BAD_REQUEST, "Tên thể loại đã tồn tại");
      }
      genre.name = data.name;
      genre.slug = await generateUniqueSlug(Genre, data.name);
    }

    // --- 🔥 LOGIC CHECK PARENT CHUẨN ---
    if (data.parentId !== undefined) {
      // Kiểm tra nếu có gửi field parentId lên (kể cả null)
      if (data.parentId === "") {
        data.parentId = null;
      }
      // 1. Case Gỡ cha (Về Root)
      if (data.parentId === null) {
        genre.parentId = null;
      }
      // 2. Case Chọn cha mới
      else {
        // 2.1 Check: Không được chọn chính mình (Direct Loop)
        if (data.parentId.toString() === id.toString()) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            "Không thể chọn chính mình làm cha"
          );
        }

        // 2.2 Check: Parent có tồn tại không?
        const parentGenre = await Genre.findById(data.parentId);
        if (!parentGenre) {
          throw new ApiError(
            httpStatus.NOT_FOUND,
            "Thể loại cha không tồn tại"
          );
        }

        // 2.3 🔥 Check Nâng cao: Ngăn vòng lặp sâu (Deep Loop - A->B->A)
        // Kiểm tra xem Parent mới (B) có đang là con cháu của Genre hiện tại (A) không?
        // Nếu B đang là con của A, mà giờ gán A làm con của B -> Vòng lặp.
        const isCircular = await this.checkCircularDependency(
          id,
          data.parentId
        );
        if (isCircular) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            "Không thể chọn thể loại con/cháu làm cha (Vòng lặp vô tận)"
          );
        }

        // Nếu OK thì gán
        genre.parentId = new Types.ObjectId(data.parentId);
      }
    }

    // Update Fields
    if (data.description !== undefined) genre.description = data.description;
    if (data.color) genre.color = data.color;
    if (data.gradient !== undefined) genre.gradient = data.gradient; // Update gradient
    if (data.priority !== undefined) genre.priority = data.priority;
    if (data.isTrending !== undefined) genre.isTrending = data.isTrending;
    if (data.parentId !== undefined)
      genre.parentId = data.parentId ? new Types.ObjectId(data.parentId) : null;
    if (data.isActive !== undefined) genre.isActive = data.isActive;

    // Handle Image
    if (file) {
      if (genre.image)
        await deleteFileFromCloud(genre.image, "image").catch(console.error);
      genre.image = file.path;
    }

    await genre.save();
    return genre;
  }

  /**
   * 5. DELETE GENRE (Safeguard)
   */
  async deleteGenre(id: string) {
    const genre = await Genre.findById(id);
    if (!genre) throw new ApiError(httpStatus.NOT_FOUND, "Not found");

    // 🔥 Check Dependencies: Track, Album, và SUB-GENRES
    const [tracksUsing, albumsUsing, subGenres] = await Promise.all([
      Track.exists({ genres: id }),
      Album.exists({ genres: id }),
      Genre.exists({ parentId: id }), // Check nếu có con
    ]);

    if (tracksUsing || albumsUsing || subGenres) {
      const reasons = [];
      if (tracksUsing) reasons.push("Bài hát");
      if (albumsUsing) reasons.push("Album");
      if (subGenres) reasons.push("Thể loại con");

      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Không thể xóa vì đang có ${reasons.join(", ")} sử dụng.`
      );
    }

    if (genre.image)
      await deleteFileFromCloud(genre.image, "image").catch(console.error);
    await genre.deleteOne();
    return true;
  }
  /**
   * 6. TOGGLE STATUS
   */
  async toggleStatus(id: string) {
    const genre = await Genre.findById(id);
    if (!genre) throw new ApiError(httpStatus.NOT_FOUND, "Not found");

    genre.isActive = !genre.isActive;
    await genre.save();
    return genre;
  }
  async checkCircularDependency(
    genreId: string,
    newParentId: string
  ): Promise<boolean> {
    let currentParentId = newParentId;

    // Lần ngược lên trên cây phả hệ
    // Ví dụ: Đang định gán A làm con của B. Ta kiểm tra cha của B là ai?
    // Nếu cha của B là A -> Chết. Nếu cha của cha của B là A -> Chết.

    // Giới hạn độ sâu để tránh treo vòng lặp (VD: 10 cấp)
    for (let i = 0; i < 10; i++) {
      if (!currentParentId) return false; // Đã lên tới Root -> An toàn
      if (currentParentId.toString() === genreId.toString()) return true; // Trùng -> Vòng lặp!

      const parent = await Genre.findById(currentParentId)
        .select("parentId")
        .lean();

      // Nếu không tìm thấy hoặc đã là root
      if (!parent || !parent.parentId) return false;

      currentParentId = parent.parentId.toString();
    }

    return false;
  }
  /**
   * 4. GET GENRE DETAIL
   * Bao gồm: Info, Sub-genres, và Breadcrumbs
   */
  async getGenreBySlug(slug: string) {
    // 1. Lấy thông tin Genre hiện tại
    const genre = await Genre.findOne({ slug })
      .populate("parentId", "_id name slug image color") // Lấy info cha trực tiếp
      .lean();

    if (!genre) {
      throw new ApiError(httpStatus.NOT_FOUND, "Không tìm thấy thể loại");
    }

    // 2. Lấy danh sách Thể loại con (Sub-genres)
    // Giúp UI hiển thị: "Khám phá thêm trong dòng nhạc này"
    const subGenres = await Genre.find({
      parentId: genre._id,
      isActive: true, // Chỉ lấy con đang active
    })
      .select("_id name slug image trackCount priority")
      .sort({ priority: -1, trackCount: -1 }) // Sắp xếp theo độ ưu tiên & độ phổ biến
      .lean();

    // 3. Build Breadcrumbs (Truy xuất ngược lên Root)
    // Giúp UI hiển thị: Trang chủ > Pop > K-Pop
    const breadcrumbs = await this.buildBreadcrumbs(genre);

    return {
      ...genre,
      subGenres, // List con
      breadcrumbs, // Đường dẫn cha ông
    };
  }

  // --- HELPER: Build Breadcrumbs ---
  // Input: Genre hiện tại (đã lean)
  // Output: Array [{_id, name, slug}, {_id, name, slug}...]
  async buildBreadcrumbs(currentGenre: any) {
    const crumbs = [];
    let currentParentId = currentGenre.parentId?._id || currentGenre.parentId;

    // Lặp ngược lên trên cho đến khi hết cha (gặp Root)
    // Giới hạn 10 cấp để an toàn, dù thực tế Genre hiếm khi sâu quá 3 cấp
    for (let i = 0; i < 10; i++) {
      if (!currentParentId) break;

      const parent = await Genre.findById(currentParentId)
        .select("_id name slug parentId")
        .lean();

      if (!parent) break;

      crumbs.unshift(parent); // Đẩy vào đầu mảng để thứ tự là Root -> Child
      currentParentId = parent.parentId;
    }

    return crumbs;
  }
}

export default new GenreService();
