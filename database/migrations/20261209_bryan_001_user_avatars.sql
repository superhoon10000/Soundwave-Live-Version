-- Profile pictures, one per user. Images are stored in PostgreSQL so
-- every teammate's local setup works without extra file storage.
CREATE TABLE user_avatars (
    user_id BIGINT PRIMARY KEY,

    content_type TEXT NOT NULL,

    image BYTEA NOT NULL,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_avatars_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT user_avatars_content_type_supported
        CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),

    CONSTRAINT user_avatars_image_size
        CHECK (octet_length(image) BETWEEN 1 AND 2097152)
);
