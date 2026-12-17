CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL, 
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001

CREATE TABLE accounts (
    id INTEGER NOT NULL AUTO_INCREMENT, 
    username VARCHAR(32) NOT NULL, 
    password_hash VARCHAR(255) NOT NULL, 
    `admin` BOOL NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (username)
);

CREATE TABLE songs (
    id VARCHAR(64) NOT NULL, 
    title VARCHAR(100) NOT NULL, 
    artist VARCHAR(100) NOT NULL, 
    language VARCHAR(20) NOT NULL, 
    cover INTEGER NOT NULL, 
    position INTEGER NOT NULL, 
    demo BOOL NOT NULL, 
    PRIMARY KEY (id)
);

CREATE TABLE streams (
    id INTEGER NOT NULL AUTO_INCREMENT, 
    date DATE NOT NULL, 
    time TIME NOT NULL, 
    title VARCHAR(100) NOT NULL, 
    type VARCHAR(20) NOT NULL, 
    demo BOOL NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_stream_start UNIQUE (date, time)
);

CREATE TABLE favorites (
    account_id INTEGER NOT NULL, 
    song_id VARCHAR(64) NOT NULL, 
    PRIMARY KEY (account_id, song_id), 
    FOREIGN KEY(account_id) REFERENCES accounts (id) ON DELETE CASCADE, 
    FOREIGN KEY(song_id) REFERENCES songs (id) ON DELETE CASCADE
);

CREATE TABLE logins (
    digest VARCHAR(64) NOT NULL, 
    account_id INTEGER NOT NULL, 
    expires INTEGER NOT NULL, 
    PRIMARY KEY (digest), 
    FOREIGN KEY(account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE INDEX ix_logins_expires ON logins (expires);

INSERT INTO alembic_version (version_num) VALUES ('0001');

