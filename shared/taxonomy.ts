/**
 * The skill taxonomy: the single source of truth for what SkillRadar can recognise.
 *
 * - `aliases` match case-insensitively on token boundaries.
 * - `pattern` replaces the name and aliases when a word is ambiguous in prose ("Go", "R", "Express").
 * - `implies` means "someone who knows this can be assumed to know that" and is followed transitively.
 * - `effort` is a hand-assigned rough guide for someone who can already program:
 *   1 = days, 2 = weeks, 3 = months. It is an opinion, not a measurement.
 */
export type Category = 'language' | 'frontend' | 'backend' | 'data' | 'ml' | 'cloud' | 'mobile' | 'security' | 'testing' | 'foundations'

export interface Skill {
  slug: string
  name: string
  category: Category
  effort: 1 | 2 | 3
  aliases: string[]
  implies: string[]
  pattern?: RegExp
}

type Extra = { a?: string[]; i?: string[]; p?: RegExp }
const s = (slug: string, name: string, category: Category, effort: 1 | 2 | 3, x: Extra = {}): Skill => ({
  slug, name, category, effort, aliases: x.a ?? [], implies: x.i ?? [], ...(x.p ? { pattern: x.p } : {}),
})

export const SKILLS: Skill[] = [
  // Languages
  s('python', 'Python', 'language', 2, { a: ['python3'] }),
  s('java', 'Java', 'language', 3, { a: ['core java', 'java 8', 'java 11', 'java 17'] }),
  s('javascript', 'JavaScript', 'language', 2, { a: ['java script', 'es6', 'ecmascript'] }),
  s('typescript', 'TypeScript', 'language', 1, { i: ['javascript'] }),
  // "Go" only counts in a list ("Java, Go or Python"); "go-to-market" and "go above" must not.
  s('go', 'Go', 'language', 2, { p: /\b[Gg]o[Ll]ang\b|(?<=[,/(]\s?|\b(?:or|and|in|with|at|as|using) )Go(?=\s*(?:[,/).;]|$|or\b|and\b|\([Pp]referred|programming\b|services\b|lang\b))|\bGo(?=\s*(?:,|\/|or\b|and\b)\s*(?:C\+\+|C#|Python|Java|JavaScript|TypeScript|Rust|Ruby|Kotlin|Scala|PHP|Perl|Node(?:\.?js)?))|(?<=(?:C\+\+|C#|Python|Java|JavaScript|TypeScript|Rust|Ruby|Kotlin|Scala|PHP|Perl|Node(?:\.?js)?)\s*(?:,|\/|or|and|,\s*(?:or|and))\s*)Go\b(?!-)/gm }),
  s('cpp', 'C++', 'language', 3, { a: ['cpp'], i: ['c'] }),
  s('c', 'C', 'language', 3, { p: /(?<![\w&+#.])C(?=\/C\+\+|\s*(?:,|\/|or\b|and\b)\s*(?:C\+\+|Java|Python|C#|Go|Rust))|(?<=(?:C\+\+|Java|Python|Rust)\s*(?:,|\/|or|and)\s*)C(?![\w+#&'’-])|(?<=\b[Ee]mbedded )C(?![\w+#])|\bC(?= programming\b)/g }),
  s('csharp', 'C#', 'language', 3, { a: ['c sharp'] }),
  s('rust', 'Rust', 'language', 3, { p: /\bRust\b/g }),
  s('kotlin', 'Kotlin', 'language', 2),
  s('swift', 'Swift', 'language', 2, { p: /\bSwift(?:UI)?\b(?! (?:action|response|resolution|decision))/g }),
  s('php', 'PHP', 'language', 2),
  s('ruby', 'Ruby', 'language', 2),
  s('scala', 'Scala', 'language', 3),
  s('r', 'R', 'language', 2, { p: /(?<=(?:Python|SQL|SAS|Java|Scala|MATLAB)\s*(?:,|\/|or|and|,\s*(?:or|and))\s*)R(?![\w&'’+-])|(?<![\w&.])R(?=\s*(?:,|\/|or\b|and\b)\s*(?:Python|SQL|SAS|Scala|MATLAB|NumPy|Pandas))/g }),
  s('sql', 'SQL', 'language', 2),
  s('bash', 'Shell scripting', 'language', 1, { a: ['bash'], p: /\bbash\b|\bshell[- ]script(?:s|ing)?\b|\bunix (?:shell|scripting)\b|\bShell(?=\s*(?:,|\/|or\b|and\b)\s*(?:Python|Perl|PowerShell))|(?<=\b(?:Python|Perl|PowerShell)\s*(?:,|\/|or|and|,\s*(?:or|and))\s*)Shell\b/gi }),

  // Frontend
  s('html', 'HTML', 'frontend', 1, { a: ['html5'] }),
  s('css', 'CSS', 'frontend', 1, { a: ['css3', 'sass', 'scss'] }),
  s('react', 'React', 'frontend', 2, { p: /\breact(?:\.?js)?\b(?![ -]native)(?! (?:to|quickly|with speed))/gi, i: ['javascript'] }),
  s('nextjs', 'Next.js', 'frontend', 1, { a: ['nextjs', 'next js'], i: ['react'] }),
  s('redux', 'Redux', 'frontend', 1, { i: ['javascript'] }),
  s('angular', 'Angular', 'frontend', 2, { a: ['angularjs', 'angular.js'], i: ['javascript'] }),
  s('vue', 'Vue', 'frontend', 2, { a: ['vue.js', 'vuejs'], i: ['javascript'] }),
  s('tailwind', 'Tailwind CSS', 'frontend', 1, { a: ['tailwind', 'tailwindcss'], i: ['css'] }),
  s('webpack', 'Build tooling', 'frontend', 1, { a: ['webpack', 'vite', 'rollup'] }),
  s('accessibility', 'Web accessibility', 'frontend', 1, { a: ['wcag', 'a11y'] }),
  s('figma', 'Figma', 'frontend', 1),

  // Backend
  s('nodejs', 'Node.js', 'backend', 2, { a: ['nodejs', 'node js'], i: ['javascript'] }),
  s('express', 'Express', 'backend', 1, { a: ['express.js', 'expressjs'], p: /\bexpress\.?js\b|(?<=Node(?:\.?js)?\s*(?:,|\/|and|with|\()\s*)Express\b/gi, i: ['nodejs'] }),
  s('nestjs', 'NestJS', 'backend', 1, { a: ['nest.js'], i: ['nodejs', 'typescript'] }),
  s('spring', 'Spring Boot', 'backend', 2, { a: ['springboot', 'spring framework', 'spring mvc', 'spring cloud'], p: /\bspring[ -]?boot\b|\bspring (?:framework|mvc|cloud|data|security)\b|(?<=Java\s*(?:,|\/|and|with)\s*)Spring\b/gi, i: ['java'] }),
  s('hibernate', 'Hibernate', 'backend', 1, { a: ['jpa'], i: ['java'] }),
  s('django', 'Django', 'backend', 2, { i: ['python'] }),
  s('flask', 'Flask', 'backend', 1, { i: ['python'] }),
  s('fastapi', 'FastAPI', 'backend', 1, { a: ['fast api'], i: ['python'] }),
  s('rails', 'Ruby on Rails', 'backend', 2, { a: ['rails'], i: ['ruby'] }),
  s('dotnet', '.NET', 'backend', 2, { p: /(?<!\w)(?:asp)?\.net(?: core)?\b/gi, i: ['csharp'] }),
  s('rest', 'REST APIs', 'backend', 1, { a: ['rest', 'rest api'], p: /\bREST(?:[Ff]ul)?\b(?:[ -]?APIs?)?|\b[Rr]est[Ff]ul\b|\b[Rr]est[ -](?:API|api)s?\b/g }),
  s('graphql', 'GraphQL', 'backend', 1),
  s('grpc', 'gRPC', 'backend', 1, { a: ['protobuf', 'protocol buffers'] }),
  s('microservices', 'Microservices', 'backend', 2, { a: ['microservice', 'micro-service', 'micro-services', 'micro services'] }),
  s('postgresql', 'PostgreSQL', 'backend', 2, { a: ['postgres'], i: ['sql'] }),
  s('mysql', 'MySQL', 'backend', 1, { i: ['sql'] }),
  s('mongodb', 'MongoDB', 'backend', 1, { a: ['mongo'] }),
  s('redis', 'Redis', 'backend', 1),
  s('cassandra', 'Cassandra', 'backend', 2),
  s('dynamodb', 'DynamoDB', 'backend', 1),
  s('elasticsearch', 'Elasticsearch', 'backend', 2, { a: ['elastic search', 'opensearch'] }),
  s('kafka', 'Kafka', 'backend', 2, { a: ['apache kafka'] }),
  s('rabbitmq', 'RabbitMQ', 'backend', 1),

  // Data
  s('pandas', 'Pandas', 'data', 1, { i: ['python'] }),
  s('numpy', 'NumPy', 'data', 1, { i: ['python'] }),
  s('spark', 'Apache Spark', 'data', 2, { a: ['spark', 'pyspark'], p: /\b(?:[Aa]pache )?Spark\b(?! (?:joy|curiosity|innovation|AR))|\b[Pp]y-?[Ss]park\b/g }),
  s('hadoop', 'Hadoop', 'data', 2, { a: ['hdfs', 'mapreduce'] }),
  s('hive', 'Hive', 'data', 1, { p: /\b(?:Apache )?Hive\b/g, i: ['sql'] }),
  s('flink', 'Apache Flink', 'data', 2, { a: ['flink'] }),
  s('airflow', 'Airflow', 'data', 1, { a: ['apache airflow'], i: ['python'] }),
  s('dbt', 'dbt', 'data', 1, { i: ['sql'] }),
  s('snowflake', 'Snowflake', 'data', 1, { i: ['sql'] }),
  s('databricks', 'Databricks', 'data', 1),
  s('bigquery', 'BigQuery', 'data', 1, { a: ['big query'], i: ['sql'] }),
  s('redshift', 'Redshift', 'data', 1, { i: ['sql'] }),
  s('etl', 'ETL pipelines', 'data', 2, { a: ['etl', 'elt', 'data pipelines', 'data pipeline'] }),
  s('datamodeling', 'Data modelling', 'data', 2, { a: ['data modeling'], p: /\bdata ?model(?:l)?ing\b|\bdimensional model(?:l?ing|s)\b/gi }),
  s('tableau', 'Tableau', 'data', 1),
  s('powerbi', 'Power BI', 'data', 1, { a: ['powerbi'] }),
  s('looker', 'Looker', 'data', 1),
  s('excel', 'Excel', 'data', 1, { p: /\b(?:MS |Microsoft |advanced )?Excel\b(?! (?:at|in|as)\b)/g }),
  s('statistics', 'Statistics', 'data', 3, { a: ['statistical analysis', 'statistical modeling', 'statistical modelling', 'hypothesis testing'], p: /\bstatistics\b|\bstatistical (?:analysis|model(?:l)?ing|methods|concepts|validation|techniques|(?:and|&) (?:machine|ml|mathematical))(?![\w-])|\bhypothesis testing\b/gi }),

  // Machine learning
  s('ml', 'Machine learning', 'ml', 3, { a: ['machine-learning', 'ml models', 'ml algorithms'] }),
  s('deeplearning', 'Deep learning', 'ml', 3, { a: ['neural networks'], i: ['ml'] }),
  s('pytorch', 'PyTorch', 'ml', 2, { i: ['python'] }),
  s('tensorflow', 'TensorFlow', 'ml', 2, { a: ['keras'], i: ['python'] }),
  s('sklearn', 'scikit-learn', 'ml', 1, { a: ['sklearn', 'scikit learn'], i: ['python'] }),
  s('nlp', 'NLP', 'ml', 2, { a: ['natural language processing'] }),
  s('cv', 'Computer vision', 'ml', 2, { a: ['opencv'] }),
  s('llm', 'LLMs', 'ml', 2, { a: ['llm', 'large language model', 'large language models', 'generative ai', 'genai', 'gen ai'] }),
  s('rag', 'RAG', 'ml', 1, { p: /\bRAG\b|\bretrieval[- ]augmented generation\b/g, i: ['llm'] }),
  s('langchain', 'LangChain', 'ml', 1, { a: ['langgraph', 'llamaindex'], i: ['llm'] }),
  s('agents', 'AI agents', 'ml', 2, { a: ['agentic', 'ai agent', 'agentic ai', 'multi-agent'], i: ['llm'], p: /\bagentic\b|\b(?:ai|llm|autonomous)[- ]agents?\b|\bmulti-agent\b|\bagents(?=,? (?:or|and) (?:LLM|RAG))|(?<=\b(?:LLMs?|RAG)\b[^.;]{0,50}, (?:or |and )?)agents\b/gi }),
  s('vectordb', 'Vector databases', 'ml', 1, { a: ['vector database', 'vector db', 'vector dbs', 'vector store', 'vector stores', 'pinecone', 'pgvector', 'milvus', 'weaviate'] }),
  s('huggingface', 'Hugging Face', 'ml', 1, { a: ['huggingface'] }),
  s('mlops', 'MLOps', 'ml', 2, { a: ['mlflow', 'kubeflow', 'sagemaker'] }),

  // Cloud and infrastructure
  s('aws', 'AWS', 'cloud', 2, { a: ['amazon web services'] }),
  s('azure', 'Azure', 'cloud', 2, { p: /\bazure\b(?!(?:\s+|\/)(?:devops|repos|boards|pipelines|ad|entra|active directory)\b)/gi }),
  s('gcp', 'Google Cloud', 'cloud', 2, { a: ['gcp', 'google cloud platform'], p: /\bgcp\b|\bgoogle cloud(?: platform)?\b(?!\s+(?:partner|next|bigquery|storage)\b)/gi }),
  s('docker', 'Docker', 'cloud', 1, { p: /\bdocker\b|\bcontaineri[sz](?:ation|ed)\b|\bcontainer-based\b/gi }),
  s('kubernetes', 'Kubernetes', 'cloud', 2, { a: ['k8s', 'eks', 'gke', 'aks'], i: ['docker'] }),
  s('helm', 'Helm', 'cloud', 1, { p: /\bHelm\b/g, i: ['kubernetes'] }),
  s('terraform', 'Terraform', 'cloud', 1, { a: ['infrastructure as code', 'infrastructure-as-code', 'iac'] }),
  s('ansible', 'Ansible', 'cloud', 1),
  s('cicd', 'CI/CD', 'cloud', 1, { a: ['ci / cd', 'ci-cd', 'continuous integration', 'continuous delivery', 'continuous deployment', 'github actions', 'gitlab ci', 'azure devops', 'azure pipelines'] }),
  s('jenkins', 'Jenkins', 'cloud', 1, { i: ['cicd'] }),
  s('linux', 'Linux', 'cloud', 2, { a: ['unix'] }),
  s('prometheus', 'Prometheus and Grafana', 'cloud', 1, { a: ['prometheus', 'grafana'] }),
  s('observability', 'Observability', 'cloud', 1, { a: ['opentelemetry', 'datadog', 'splunk'] }),
  s('networking', 'Networking', 'cloud', 2, { a: ['computer networking'], p: /\btcp\/ip\b|\bBGP\b|\bload ?balanc(?:ing|ers?)\b|\bVPN (?:technolog(?:y|ies)|gateways?)\b|(?<=^\W{0,3})networking(?=:)|\bnetworking(?=,? and OS\b)|\bIP (?:networking|routing)\b|\b(?:computer|cloud|network|data cent(?:er|re)) networking\b|\bnetwork(?:ing)? (?:concepts|protocols?|fundamentals|principles|security|troubleshooting|administration)\b|(?<=\b(?:linux|windows|systems?|storage|security|fundamentals|os)\s*(?:,|\/|and|or|,\s*and)\s*)networking\b|\bnetworking(?=\s*(?:,|\/|and\b)\s*(?:and\s+)?(?:linux|storage|security|cybersecurity|container|operating))/gi }),

  // Mobile
  s('android', 'Android', 'mobile', 3, { p: /(?<!\b(?:windows|macos)\b[^.;]{0,40})\bandroid\b(?!\s+(?:phones?|devices?|users?|tablets?)\b)(?![^.;]{0,40}\b(?:windows|macos)\b)/gi }),
  s('compose', 'Jetpack Compose', 'mobile', 1, { a: ['jetpack compose'], i: ['kotlin', 'android'] }),
  s('ios', 'iOS', 'mobile', 3, { p: /(?<!\b(?:Windows|macOS)\b[^.;]{0,40})\biOS\b(?![^.;]{0,40}\b(?:Windows|macOS)\b)/g }),
  s('reactnative', 'React Native', 'mobile', 2, { a: ['react-native'], i: ['react'] }),
  s('flutter', 'Flutter', 'mobile', 2),

  // Security
  s('appsec', 'Application security', 'security', 2, { a: ['owasp', 'secure coding', 'penetration testing', 'vulnerability assessment', 'pentesting', 'vapt'] }),
  s('siem', 'SIEM', 'security', 2),
  s('iam', 'Identity and access', 'security', 1, { p: /\bIAM\b|\bEntra ID\b|\bRBAC\b|\bOAuth ?2?(?:\.0)?\b|\bSAML\b|\bidentity and access management\b/g }),

  // Testing
  s('selenium', 'Selenium', 'testing', 1),
  s('playwright', 'Playwright', 'testing', 1),
  s('cypress', 'Cypress', 'testing', 1),
  s('junit', 'JUnit', 'testing', 1, { a: ['testng', 'mockito'], i: ['java'] }),
  s('pytest', 'pytest', 'testing', 1, { i: ['python'] }),
  s('jest', 'Jest', 'testing', 1, { p: /\bJest\b/g, i: ['javascript'] }),
  s('unittesting', 'Automated testing', 'testing', 1, { a: ['unit testing', 'test automation'], p: /\bunit[- ]test(?:s|ing)?\b|\btest(?:ing)? automation\b|\bautomat(?:ed|ion) test(?:s|ing)?\b|\bintegration test(?:s|ing)\b|\btdd\b|\btest[- ]driven development\b/gi }),
  s('postman', 'Postman', 'testing', 1),

  // Foundations
  s('dsa', 'Data structures and algorithms', 'foundations', 3, { a: ['dsa', 'data structures', 'algorithms'], p: /(?<!\b(?:reporting|report|table) )\bdata structures?\b|\bdsa\b|(?<!\b(?:ranking|learning|ml|ai|matching|routing|recommendation|scheduling|pricing|search|trading|statistical|computational|optimi[sz]ation|clustering|encryption|cryptographic|control|vision|processing|compression|proprietary) |techniques\/)\balgorithms\b(?! (?:in|for|that|to|used|which)\b)/gi }),
  s('systemdesign', 'System design', 'foundations', 3, { a: ['high-level design', 'low-level design', 'hld', 'lld'] }),
  s('distributed', 'Distributed systems', 'foundations', 3, { a: ['distributed computing'], p: /\bdistributed,? (?:and(?:\/or)? )?(?:[\w-]+ ){0,3}systems?\b|\bdistributed (?:computing|architecture)\b/gi }),
  s('oop', 'Object-oriented design', 'foundations', 2, { a: ['oop', 'object oriented'], p: /\bobject[- ]oriented\b|\boops?\b|\boo design\b|(?<!\b(?:system|cloud|ui|ux|component|architectur(?:e|al)|integration|agent|prompt|interaction) )\bdesign patterns\b/gi }),
  s('concurrency', 'Concurrency', 'foundations', 2, { a: ['multithreading', 'multi-threading', 'multithreaded'], p: /\bconcurrency\b|\bmulti-?thread(?:ing|ed)\b|\bconcurrent (?:\w+ )?(?:systems?|programming)\b/gi }),
  s('os', 'Operating systems', 'foundations', 2, { p: /\boperating[- ]systems?\b(?=[^.]*\b(?:fundamentals|concepts|data structures|internals)\b)|(?<=\b(?:knowledge|understanding|grasp) of )operating systems\b|\boperating systems(?=:)|\bOS (?:fundamentals|concepts|internals)\b/gi }),
  s('git', 'Git', 'foundations', 1, { p: /\bgit\b(?!lab)|\b(?:version|source) control\b/gi }),
  s('agile', 'Agile', 'foundations', 1, { p: /\bagile\b(?=(?: |\/)(?:method|develop|environment|team|practice|process|framework|ceremon|mindset|deliver|product|ways|approach|principle|software|scrum|sprint))|\bscrum\b(?! master)/gi }),
]

export const SKILL_BY_SLUG = new Map(SKILLS.map((k) => [k.slug, k]))
export const skillName = (slug: string) => SKILL_BY_SLUG.get(slug)?.name ?? slug

/** Everything a person can be assumed to know, given what they listed. */
export function closure(slugs: Iterable<string>): Set<string> {
  const known = new Set<string>()
  const stack = [...slugs]
  while (stack.length) {
    const slug = stack.pop()!
    const skill = SKILL_BY_SLUG.get(slug)
    if (!skill || known.has(slug)) continue
    known.add(slug)
    stack.push(...skill.implies)
  }
  return known
}

export const FAMILIES = {
  backend: 'Backend', frontend: 'Frontend', fullstack: 'Full stack', software: 'Software engineering',
  ml: 'ML and AI', data: 'Data engineering', analytics: 'Data analytics', devops: 'DevOps and SRE',
  mobile: 'Mobile', qa: 'QA and testing', security: 'Security', support: 'Technical support',
} as const
export type Family = keyof typeof FAMILIES

export const LEVELS = { intern: 'Internship', fresher: 'Fresher (0–1 years)', junior: 'Early career (2 years)', mid: 'Mid level (3–5 years)', senior: 'Senior' } as const
export type Level = keyof typeof LEVELS

export const STAGES = ['saved', 'applied', 'interview', 'offer', 'rejected'] as const
export type Stage = (typeof STAGES)[number]
