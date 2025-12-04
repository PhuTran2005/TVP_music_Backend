import express from "express";
import authRoutes from "./auth.route";
import userRoutes from "./user.route";
import trackRoutes from "./track.route";
import albumRoutes from "./album.route";
import playlistRoutes from "./playlist.route";
import interactionRoutes from "./interaction.route";
import searchRoutes from "./search.route";
import genreRoutes from "./genre.route";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/tracks", trackRoutes);
router.use("/albums", albumRoutes);
router.use("/playlists", playlistRoutes);
router.use("/interactions", interactionRoutes);
router.use("/search", searchRoutes);

router.use("/genres", genreRoutes);

export default router;
