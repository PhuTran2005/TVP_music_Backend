import express from "express";
import { search } from "../controllers/search.controller";

const router = express.Router();
router.get("/", search); // GET /api/search?q=son tung
export default router;
