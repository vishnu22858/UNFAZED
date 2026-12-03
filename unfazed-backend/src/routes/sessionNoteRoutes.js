const express = require('express');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');
const controller = require('../controllers/sessionNoteController');

const router = express.Router();
router.use(authenticate, requireDatabase);
router.get('/', controller.list);
router.post('/', controller.create);
router.get('/:id', controller.detail);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);
module.exports = router;
