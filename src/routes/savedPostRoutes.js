const express = require('express');
const {
  getSavedPosts,
  savePost,
  deleteSavedPost,
} = require('../controllers/savedPostController');
const { protectUser } = require('../middleware/auth');

const router = express.Router();

router.get('/user/saved-posts', protectUser, getSavedPosts);
router.post('/user/saved-posts', protectUser, savePost);
router.delete('/user/saved-posts/:postType/:postId', protectUser, deleteSavedPost);

module.exports = router;
