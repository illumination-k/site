---
uuid: d25f2fac-eda2-4f52-8a33-4d772c21ce06
title: SQLAlchemy + mypy + pytestの環境を整える
description: "SQLAlchemyは素晴らしいORMですが、`django`等と違ってテストや、migrationは自分でセットアップする必要があります。この記事では、alembic, pytest, mypyを使った環境をセットアップします。"
lang: ja
category: techblog
tags:
  - python
  - sqlalchemy
created_at: "2022-08-08T17:49:14+00:00"
updated_at: "2026-12-31T00:00:00+00:00"
---

## TL;DR

SQLAlchemyは素晴らしいORMですが、`django`等と違ってテストや、migrationは自分でセットアップする必要があります。
ツールは色々あると思いますが、今回は以下の構成で環境を整えます。また、型があると嬉しいので`mypy`でチェックします。

- migration -> alembic
- test -> pytest

実際にやることとしては、以下です。

1. テスト環境のセットアップ
2. `User`と`Post`モデルを作成
3. テスト
4. Migration

::gh-card[illumination-k/sqlalchemy-starter]

2026年12月に、SQLAlchemy 2.1の書き方に合わせて記事のコードを更新しました（Python 3.13、SQLAlchemy 2.1.10で動作確認）。上のレポジトリは、初版で使っていたSQLAlchemy 1.4のままです。

SQLAlchemyは2.0で書き方が大きく変わりました。初版のコードにあった`create_engine`の`encoding`、`Base.metadata.bind`、文字列をそのまま渡す`connection.execute`は、2系では使えません。

## Install

好きなツールを使ってください。最近は`poetry`を使っています。

```bash
poetry add sqlalchemy "psycopg[binary]"
poetry add --group dev pytest mypy alembic sqlalchemy-utils
```

PostgreSQLのドライバには`psycopg`（psycopg 3）を使います。

1.4の頃は、型チェックのためにmypyのプラグイン（`sqlalchemy[mypy]`）が必要でした。2.0からはモデルの型アノテーションがそのまま型チェックに使われ、プラグインは2.1で削除されています。そのため、mypyの設定に追加するものはありません。

`pyproject.toml`は以下のようになります。

```toml title=pyproject.toml
[project]
name = "sqlalchemy-starter"
version = "0.1.0"
description = ""
authors = [{ name = "illumination-k", email = "illumination.k.27@gmail.com" }]
license = "MIT"
requires-python = ">=3.11"
dependencies = [
    "sqlalchemy (>=2.1.10,<3.0.0)",
    "psycopg[binary] (>=3.3.11,<4.0.0)",
]

[dependency-groups]
dev = [
    "pytest (>=9.2.0,<10.0.0)",
    "mypy (>=2.5.0,<3.0.0)",
    "alembic (>=1.20.1,<2.0.0)",
    "sqlalchemy-utils (>=0.43.0,<0.44.0)",
]

[tool.poetry]
package-mode = false

[build-system]
requires = ["poetry-core>=2.0.0,<3.0.0"]
build-backend = "poetry.core.masonry.api"
```

## DBのセットアップ

migrationできるようにします。

```bash
alembic init migrations
```

DBも準備します。`postgresql`を使用します。永続化したい場合はvolumeのコメントアウトを解除してください。

```yaml title=docker-compose.yaml
services:
  db:
    image: postgres:17
    container_name: postgres
    # volumes:
    #   - ./postgres_data:/var/lib/postgresql/data
    ports:
      - 5432:5432
    environment:
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=postgres
      - POSTGRES_DB=main
```

## ディレクトリ構成

以下のようなディレクトリ構成を使用します。`models`の中身を分割できるようにしておきます。

```
./
├── alembic.ini
├── docker-compose.yaml
├── migrations/
│  ├── env.py
│  ├── README
│  ├── script.py.mako
│  └── versions/
├── models/
│  ├── __init__.py
│  ├── base.py # 全体で使うクラス・関数を置く
│  └── blog.py # 実際のモデル
├── poetry.lock
├── pyproject.toml
└── tests/
   ├── __init__.py
   ├── conftest.py
   └── test_blog.py
```

## 1. Test環境のセットアップ

まず、全体で使うもの（DBへのURLの取得、`DeclarativeBase`を継承した`Base`、セッション中のクエリのカウントクラス）を`models/base.py`に置きます。
クエリのカウントはテストで主に使うかと思うので、場所はここじゃないほうがいいかもしれません。

```python title=models/base.py
from typing import Any, Self

from sqlalchemy import Connection, event
from sqlalchemy.orm import DeclarativeBase


def get_postgres_url(database: str = "main", port: str = "5432") -> str:
    return f"postgresql+psycopg://postgres:postgres@localhost:{port}/{database}"


class Base(DeclarativeBase):
    pass


class QueryCounter:
    """
    Queryの数をカウントできるようにする
    https://stackoverflow.com/questions/19073099/how-to-count-sqlalchemy-queries-in-unit-tests
    """

    def __init__(self, connection: Connection) -> None:
        self.engine = connection.engine
        self.count = 0

    def callback(self, *args: Any, **kwargs: Any) -> None:
        self.count += 1

    def __enter__(self) -> Self:
        event.listen(self.engine, "before_cursor_execute", self.callback)
        return self

    def __exit__(self, *args: Any) -> None:
        event.remove(self.engine, "before_cursor_execute", self.callback)
```

`conftest.py`で、テスト用のデータベースとテスト用のセッションを作成する`fixture`を書きます。

テストを便利にするため、テスト用のデータベースの設定をコマンドライン上で上書きできるようにします。

- **テスト用のデータベースはpytestのsession単位で初期化されます。**
- **テスト用のセッションはpytestのfunction単位で初期化されます。**

また、relationが存在する場合、`drop_all`がうまくいかないので、`SET CONSTRAINTS ALL DEFERRED;`で制約を無効にしています。
mysqlの場合は`SET FOREIGN_KEY_CHECKS=0;`を使ってください。

```python title=tests/conftest.py
import dataclasses
from collections.abc import Generator

import pytest
from sqlalchemy import Connection, create_engine, text
from sqlalchemy.orm import Session, scoped_session, sessionmaker
from sqlalchemy_utils import create_database, database_exists  # type: ignore

from models.base import Base, get_postgres_url


@dataclasses.dataclass
class DBSetting:
    port: str = "5432"
    database: str = "test"
    echo: bool = False


def pytest_addoption(parser: pytest.Parser) -> None:
    """
    コマンドライン上でテストデータベースの設定の上書きができるようにします。
    """
    parser.addoption("--port", action="store", default="5432")
    parser.addoption("--database", action="store", default="test")
    parser.addoption("--echo", action="store_true")


@pytest.fixture(scope="session")
def db_setting(request: pytest.FixtureRequest) -> DBSetting:
    return DBSetting(
        port=request.config.getoption("--port"),
        database=request.config.getoption("--database"),
        echo=request.config.getoption("--echo"),
    )


@pytest.fixture(scope="session")
def connection(db_setting: DBSetting) -> Generator[Connection, None, None]:
    """
    test sessionが開始されると、connectionを作ります。
    test用のデータベースがなければ作成したあと接続します。
    """
    TEST_SQLALCHEMY_DATABASE_URL = get_postgres_url(
        port=db_setting.port, database=db_setting.database
    )
    engine = create_engine(TEST_SQLALCHEMY_DATABASE_URL, echo=db_setting.echo)

    if not database_exists(TEST_SQLALCHEMY_DATABASE_URL):
        create_database(TEST_SQLALCHEMY_DATABASE_URL)

    with engine.connect() as connection:
        yield connection


@pytest.fixture(scope="session")
def testdb(connection: Connection) -> Generator[None, None, None]:
    """
    test sessionが開始されると、メタデータ上にあるテーブルの作成を行います。
    test sessionが終了すると、作成されたテーブルをすべて削除します。
    """
    Base.metadata.create_all(connection)
    connection.commit()

    yield

    connection.execute(text("SET CONSTRAINTS ALL DEFERRED;"))
    Base.metadata.drop_all(connection)
    connection.commit()


@pytest.fixture(scope="function")
def test_session(
    testdb: None, connection: Connection
) -> Generator[scoped_session[Session], None, None]:
    """
    各テストが開始されるたびにセッションを作成します。
    テストが終了するとロールバックします。
    """
    transaction = connection.begin()
    session = scoped_session(sessionmaker(autoflush=False, bind=connection))
    yield session
    session.remove()
    transaction.rollback()
```

## 2. Model作成

Userが複数Postを持っている普通のブログを想定します。
カラムは、`Mapped[...]`の型アノテーションと`mapped_column`で定義します。`Mapped[str | None]`のように`None`を許すとNULL可のカラムになり、mypyにも同じ型として見えます。relationも`Mapped[list["Post"]]`のように書けば、相手のモデルの型が付きます。

```python title=models/blog.py
import uuid

from sqlalchemy import TEXT, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from models.base import Base


class User(Base):
    __tablename__ = "user"
    # Mapped[uuid.UUID]は、PostgreSQLではUUID型になる
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str | None]

    posts: Mapped[list["Post"]] = relationship(back_populates="user")


class Post(Base):
    __tablename__ = "blog"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    title: Mapped[str | None]
    # Pythonの型だけでは決まらないDB側の型は、mapped_columnに渡す
    text: Mapped[str | None] = mapped_column(TEXT)

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("user.id"))
    user: Mapped["User | None"] = relationship(back_populates="posts")
```

## 3. Test

以下のような感じでテストできます。詳細が見たい場合は`--echo`とかつけるといいです。

```bash
pytest -vv tests/test_blog.py::test_counter

# 詳細が見たいとき
pytest --capture=tee-sys -vv --echo tests/test_blog.py::test_counter
```

```python title=tests/test_blog.py
from typing import Optional

from sqlalchemy.orm import scoped_session

from models.base import QueryCounter
from models.blog import Post, User


def test_user(test_session: scoped_session):
    user = User(name="a")
    test_session.add(user)
    test_session.commit()

    result: Optional[User] = test_session.query(User).filter(User.name == "a").first()
    assert result is not None
    assert user.id == result.id
    assert user.name == result.name


def test_user_post(test_session: scoped_session):
    post1 = Post(title="1", text="1")
    post2 = Post(title="2", text="2")
    posts = [post1, post2]
    user = User(name="a", posts=posts)

    test_session.add(user)
    test_session.commit()

    result: Optional[User] = test_session.query(User).filter(User.name == "a").first()
    assert result is not None
    assert len(user.posts) == len(result.posts)
    assert result.posts[0].id == post1.id
    assert result.posts[1].id == post2.id


def test_counter(test_session: scoped_session):
    with QueryCounter(test_session.connection()) as counter:
        post1 = Post(title="1", text="1")
        post2 = Post(title="2", text="2")
        posts = [post1, post2]
        user = User(name="a", posts=posts)

        test_session.add(user)
        test_session.commit()

        result: Optional[User] = (
            test_session.query(User).filter(User.name == "a").first()
        )

        assert counter.count == 3

        assert result is not None
        assert len(user.posts) == len(result.posts)

        assert counter.count == 4
```

一応DBの中身を確認しておきます。

```
docker compose exec db psql -U postgres
postgres=# \l
>  main      | postgres | UTF8     | en_US.utf8 | en_US.utf8 |
>  postgres  | postgres | UTF8     | en_US.utf8 | en_US.utf8 |
>  template0 | postgres | UTF8     | en_US.utf8 | en_US.utf8 | =c/postgres          +
>            |          |          |            |            | postgres=CTc/postgres
>  template1 | postgres | UTF8     | en_US.utf8 | en_US.utf8 | =c/postgres          +
>            |          |          |            |            | postgres=CTc/postgres
>  test      | postgres | UTF8     | en_US.utf8 | en_US.utf8 |
postgres=# \c test
test=# \dt
> Did not find any relations.
```

## 4. Migration

テストがうまくいったのでmigrationしてmain DBに反映します。

alembicで生成された`migrations/env.py`を編集します。

**Baseを継承したモデルをすべてimportする必要があります**

```python title=migrations/env.py
from models.blog import *
from models.base import Base, get_postgres_url

config = context.config
config.set_main_option("sqlalchemy.url", get_postgres_url())  # +

target_metadata = None  # -
target_metadata = Base.metadata  # +
```

alembicでmigrationします。

```bash
alembic revision --autogenerate -m "added user and post"
alembic upgrade head
```

DBに結果が反映されているかを確認します。

```
postgres=# \c main;
> You are now connected to database "main" as user "postgres".
main=# \dt
>               List of relations
>  Schema |      Name       | Type  |  Owner
> --------+-----------------+-------+----------
>  public | alembic_version | table | postgres
>  public | blog            | table | postgres
>  public | user            | table | postgres
> (3 rows)
```

## 終わりに

以上で個人的に使いやすいSQLAlchemyのテスト環境のセットアップは終わりです。
こうすればもっとよくなる！みたいなものがあれば以下のレポジトリのissueとかで教えてくれると助かります。

::gh-card[illumination-k/sqlalchemy-starter]
