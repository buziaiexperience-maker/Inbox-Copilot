// Hand-written evergreen topics. They feed the seven-day continuity buffer and demo mode.
// Each one teaches a single concept that does not change with the news cycle.

export const EVERGREEN = [
  {
    id: 'ever-next-token',
    topic: 'What a large language model actually does',
    category: 'ai_fundamentals', audience: 'everyday_people', humor: 'expectation_vs_reality',
    objective: 'Understand that a language model writes by repeatedly predicting the next piece of text.',
    misconception: 'The AI looks up answers in a giant database of facts.',
    analogy: 'It is like the autocomplete on your phone, trained on a huge library and asked to keep going one word at a time.',
    points: ['It reads your text as small pieces called tokens.', 'It predicts which token is likely to come next.', 'It adds that token and repeats, many times a second.'],
    claim: 'Large language models generate text by predicting the next token, one token at a time.',
    stat: { value: '1 token', label: 'at a time' }
  },
  {
    id: 'ever-hallucination',
    topic: 'Why AI sometimes makes things up',
    category: 'ai_misconceptions', audience: 'everyday_people', humor: 'personification',
    objective: 'Understand that AI "hallucinations" happen because models generate plausible text, not verified facts.',
    misconception: 'When the AI sounds confident, it must be right.',
    analogy: 'It is like a student who never says "I don\'t know" and fills the gap with something that sounds right.',
    points: ['The model is trained to produce likely-sounding text.', 'Sounding right and being right are different things.', 'Check important facts against a trusted source.'],
    claim: 'Language models can produce fluent, confident statements that are false, often called hallucinations.',
    stat: { value: '100%', label: 'confident, not 100% correct' }
  },
  {
    id: 'ever-context-window',
    topic: 'What a context window is',
    category: 'ai_fundamentals', audience: 'beginners', humor: 'workplace_humor',
    objective: 'Understand that a model can only consider a limited amount of text at once, its context window.',
    misconception: 'The AI remembers everything you have ever told it.',
    analogy: 'It is like a desk: only the papers on the desk right now can be read. Anything else is not there.',
    points: ['A model reads a limited amount of text at once.', 'That limit is the context window, measured in tokens.', 'If something is not in the window, the model cannot see it.'],
    claim: 'A model can only use the text that fits inside its context window when producing a response.',
    stat: { value: 'Desk', label: 'not a filing cabinet' }
  },
  {
    id: 'ever-agent',
    topic: 'What an AI agent is',
    category: 'ai_agents', audience: 'professionals', humor: 'workplace_humor',
    objective: 'Understand that an AI agent is a model that can choose and use tools in a loop to reach a goal.',
    misconception: 'An AI agent is a robot with a body.',
    analogy: 'A chatbot is a coworker who gives advice. An agent is a coworker who also opens the apps and does the task, then checks the result.',
    points: ['It gets a goal.', 'It picks a tool, uses it, and reads the result.', 'It repeats until the goal is done or it needs a human.'],
    claim: 'AI agents use a model to decide which tools to call, observe the results and continue in a loop toward a goal.',
    stat: { value: 'Loop', label: 'think, act, check' }
  },
  {
    id: 'ever-specific-prompts',
    topic: 'Why specific prompts get better answers',
    category: 'prompt_engineering', audience: 'everyday_people', humor: 'exaggeration',
    objective: 'Learn to add goal, context and format to a prompt to get more useful answers.',
    misconception: 'The AI should just know what I mean.',
    analogy: 'Asking "make me food" gets you a sandwich. Asking "vegetarian dinner for four, under 30 minutes" gets you dinner.',
    points: ['Say the goal.', 'Give the context the model cannot guess.', 'Ask for the format you want.'],
    claim: 'Giving a model a clear goal, relevant context and the desired output format generally improves the usefulness of its answers.',
    stat: { value: '3 parts', label: 'goal, context, format' }
  },
  {
    id: 'ever-training-vs-use',
    topic: 'Training versus using an AI model',
    category: 'ai_fundamentals', audience: 'beginners', humor: 'unexpected_comparison',
    objective: 'Understand the difference between training a model and running it (inference).',
    misconception: 'The AI learns from every chat in real time.',
    analogy: 'Training is going to school for years. Inference is taking a quiz: you use what you learned, you do not relearn it during the quiz.',
    points: ['Training adjusts the model using lots of example data.', 'Inference is using the trained model to answer.', 'A normal chat does not retrain the model on the spot.'],
    claim: 'Using a trained model to generate answers (inference) does not by itself update the model\'s weights.',
    stat: { value: 'School', label: 'vs the quiz' }
  },
  {
    id: 'ever-tokens',
    topic: 'Tokens are not words',
    category: 'generative_ai', audience: 'beginners', humor: 'visual_irony',
    objective: 'Understand that models process text as tokens, which can be whole words or pieces of words.',
    misconception: 'AI reads text one word at a time, like we do.',
    analogy: 'Tokens are like LEGO bricks: common words are one brick, rare or long words are built from several.',
    points: ['Text is split into tokens before the model sees it.', 'A common word can be one token; a rare word can be several.', 'Limits and prices are usually counted in tokens.'],
    claim: 'Language models split text into tokens, which may be whole words, parts of words or punctuation.',
    stat: { value: '1 word', label: 'can be several tokens' }
  },
  {
    id: 'ever-ai-vs-automation',
    topic: 'AI versus a simple automation rule',
    category: 'ai_vs_traditional', audience: 'business_owners', humor: 'expectation_vs_reality',
    objective: 'Know when a fixed rule is better than AI, and when AI helps.',
    misconception: 'Every task should use AI now.',
    analogy: 'A rule is a light switch: same input, same result. AI is a helpful intern: flexible, but you check the work.',
    points: ['Use a rule when the input and the answer are always the same.', 'Use AI when inputs are messy, like emails or documents.', 'Keep a human check where mistakes are costly.'],
    claim: 'Rule-based automation produces the same output for the same input, while generative AI output can vary and should be reviewed for important tasks.',
    stat: { value: 'Switch', label: 'vs intern' }
  }
];
