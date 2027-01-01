---
uuid: d25f2fac-eda2-4f52-8a33-4d772c21ce06
title: Setting Up SQLAlchemy + mypy + pytest
description: "SQLAlchemy is an excellent ORM, but testing and migrations are up to you. This article sets up an environment with alembic, pytest, and mypy."
lang: en
category: techblog
tags:
  - python
  - sqlalchemy
created_at: "2022-08-08T17:49:14+00:00"
updated_at: "2026-12-31T00:00:00+00:00"
---

## TL;DR

SQLAlchemy is an excellent ORM, but unlike `django` and similar frameworks, you need to set up testing and migrations yourself.
There are various tools available, but this time we will set up the environment with the following stack. We also use `mypy` for type checking since types are always welcome.

- migration -> alembic
- test -> pytest

The actual steps are:

1. Set up the test environment
2. Create `User` and `Post` models
3. Test
4. Migration

::gh-card[illumination-k/sqlalchemy-starter]

In December 2026, I updated the code in this article to the SQLAlchemy 2.1 style (tested with Python 3.13 and SQLAlchemy 2.1.10). The repository above still uses SQLAlchemy 1.4, as in the first version of this article.

SQLAlchemy changed considerably in 2.0. The `encoding` argument of `create_engine`, `Base.metadata.bind`, and passing plain strings to `connection.execute`, all of which appeared in the first version, no longer work in 2.x.

## Install

Use your preferred tool. Recently I've been using `poetry`.

```bash
poetry add sqlalchemy "psycopg[binary]"
poetry add --group dev pytest mypy alembic sqlalchemy-utils
```

We use `psycopg` (psycopg 3) as the PostgreSQL driver.

With 1.4, type checking required a mypy plugin (`sqlalchemy[mypy]`). Since 2.0, type annotations on models are used directly for type checking, and the plugin was removed in 2.1. So there is nothing to add to the mypy configuration.

`pyproject.toml` should look like this:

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

## Database Setup

Set things up so we can perform migrations.

```bash
alembic init migrations
```

Also prepare the database. We use `postgresql`. If you want persistence, uncomment the volume section.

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

## Directory Structure

We use the following directory structure. The `models` directory is set up to allow splitting its contents.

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
│  ├── base.py # Place classes and functions used across the project
│  └── blog.py # Actual models
├── poetry.lock
├── pyproject.toml
└── tests/
   ├── __init__.py
   ├── conftest.py
   └── test_blog.py
```

## 1. Setting Up the Test Environment

First, place globally used items (DB URL retrieval, the `Base` class derived from `DeclarativeBase`, session query counter class) in `models/base.py`.
The query counter is mainly used in tests, so it might be better placed elsewhere.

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
    Enables counting the number of queries.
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

In `conftest.py`, write `fixture`s that create a test database and test sessions.

To make testing convenient, we allow overriding the test database settings via command-line options.

- **The test database is initialized per pytest session.**
- **Test sessions are initialized per pytest function.**

Also, when relations exist, `drop_all` may not work properly, so we disable constraints with `SET CONSTRAINTS ALL DEFERRED;`.
For MySQL, use `SET FOREIGN_KEY_CHECKS=0;` instead.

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
    Allows overriding test database settings via command-line options.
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
    When the test session starts, creates a connection.
    Creates the test database if it doesn't exist, then connects.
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
    When the test session starts, creates tables defined in the metadata.
    When the test session ends, drops all created tables.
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
    Creates a session each time a test starts.
    Rolls back when the test ends.
    """
    transaction = connection.begin()
    session = scoped_session(sessionmaker(autoflush=False, bind=connection))
    yield session
    session.remove()
    transaction.rollback()
```

## 2. Model Creation

We assume a standard blog where a User has multiple Posts.
Columns are defined with `Mapped[...]` type annotations and `mapped_column`. Allowing `None`, as in `Mapped[str | None]`, makes the column nullable, and mypy sees the same type. Relations written as `Mapped[list["Post"]]` also get the type of the related model.

```python title=models/blog.py
import uuid

from sqlalchemy import TEXT, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from models.base import Base


class User(Base):
    __tablename__ = "user"
    # Mapped[uuid.UUID] becomes the UUID type in PostgreSQL
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str | None]

    posts: Mapped[list["Post"]] = relationship(back_populates="user")


class Post(Base):
    __tablename__ = "blog"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    title: Mapped[str | None]
    # Pass the database type to mapped_column when the Python type alone doesn't determine it
    text: Mapped[str | None] = mapped_column(TEXT)

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("user.id"))
    user: Mapped["User | None"] = relationship(back_populates="posts")
```

## 3. Test

You can test as follows. Add `--echo` if you want to see details.

```bash
pytest -vv tests/test_blog.py::test_counter

# When you want to see details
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

Let's also verify the database contents.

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

Now that the tests passed, let's run migration to reflect the changes in the main DB.

Edit the `migrations/env.py` generated by alembic.

**You must import all models that inherit from Base.**

```python title=migrations/env.py
from models.blog import *
from models.base import Base, get_postgres_url

config = context.config
config.set_main_option("sqlalchemy.url", get_postgres_url())  # +

target_metadata = None  # -
target_metadata = Base.metadata  # +
```

Run the migration with alembic.

```bash
alembic revision --autogenerate -m "added user and post"
alembic upgrade head
```

Verify that the results are reflected in the database.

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

## Conclusion

That completes my personal setup for a usable SQLAlchemy test environment.
If you have suggestions for improvement, please let me know via issues on the following repository.

::gh-card[illumination-k/sqlalchemy-starter]
