"""Validate newly generated scenes before they reach the classroom player."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, StringConstraints, model_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Option(BaseModel):
    value: Text
    label: Text


class Question(BaseModel):
    id: Text
    type: str = "single"
    question: Text
    options: list[Option] = Field(min_length=2)
    answer: list[Text] = Field(min_length=1)
    analysis: str = ""

    @model_validator(mode="after")
    def valid_answers(self) -> Self:
        values = {option.value for option in self.options}
        if len(values) != len(self.options) or not set(self.answer).issubset(values):
            raise ValueError("Invalid quiz options")
        return self


class Quiz(BaseModel):
    questions: list[Question] = Field(min_length=1)


class Slide(BaseModel):
    heading: Text
    subheading: str = ""
    bullets: list[Text] = Field(min_length=1)
    explanation: str = ""


class Scene(BaseModel):
    id: Text
    title: Text
    order: int


class QuizScene(Scene):
    type: Literal["quiz"]
    content: Quiz


class SlideScene(Scene):
    type: Literal["slide"]
    content: Slide


class Lesson(BaseModel):
    title: Text = "互动课堂"
    scenes: list[Annotated[QuizScene | SlideScene, Field(discriminator="type")]] = Field(
        min_length=1
    )

    @model_validator(mode="after")
    def check_scenes(self) -> Self:
        if not any(s.type == "slide" for s in self.scenes) or len(
            {s.id for s in self.scenes}
        ) != len(self.scenes):
            raise ValueError("A classroom needs distinct scenes and readable slides")
        return self
