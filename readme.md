## thoughts

Thoughts is a desktop SQL client for PostgreSQL, MySQL and SQLite. Rust powers the backend, Tauri hosts the desktop window, and React provides the interface. The old api-js and build-js projects are deprecated and excluded from releases.

Download the installer for your platform from [GitHub Releases](https://github.com/mikemasam/thoughts/releases/latest).

## Roadmap

- Sidebar
  - List Db connections
  - list indexes
  - list constraints
  - list columns
- Dowload Large Files
  - npm i streamsaver

- login
  - authenticate user with password as usual
  - get account
  - decrypt user aes key for membership access
- create-account
  - create account
  - store user password as hash as usual
  - generate aes key by password for membership access
- read-config
  - get user key
  - decrypt team membership key using user aes
  - use team membership eas key to decrypt team aes key 
  - use team aes key to decrypt team wide configurations 


form.KEK = Key Encryption Key - encrypted by password
user.UMK = User Master Key - encrypted by KEK
user.TAK = Team Access Key - encrypted by UMK


- name
- email 
- password_hash
- umk
- tak
- status
