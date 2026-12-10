-- Rename only the original demonstration categories; preserve custom names.
UPDATE course_categories SET name = '輕鬆起步' WHERE id = 'category-1' AND name = 'AI 入門';
UPDATE course_categories SET name = '觀念打底' WHERE id = 'category-2' AND name = '理論基礎';
UPDATE course_categories SET name = '實戰應用' WHERE id = 'category-3' AND name = '進階實作';
UPDATE course_categories SET name = '開發創造' WHERE id = 'category-4' AND name = 'AI 開發';
